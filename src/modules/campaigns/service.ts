// Regras de negócio da campanha: criar, consultar, listar mensagens e iniciar o envio.
// As rotas só validam o HTTP e chamam estas funções.

import { CampaignStatus, MessageStatus, Prisma } from "@prisma/client";
import { config } from "../../config";
import { prisma } from "../../infra/prisma/client";
import { AppError } from "../../lib/errors";
import { classifyContacts } from "./contacts";
import { extractTemplateVariables, renderTemplate } from "./template";

export type CreateCampaignInput = {
  name: string;
  template: string;
  contacts: unknown[];
};

// Enquanto existir mensagem pending ou sending, a campanha ainda não terminou o disparo.
const TERMINAL_SEND_STATUSES: MessageStatus[] = ["pending", "sending"];

export async function createCampaign(input: CreateCampaignInput) {
  const name = input.name.trim();
  const template = input.template.trim();

  // Nome e template são obrigatórios e têm teto em config.ts / .env.
  if (!name) {
    throw new AppError(
      400,
      "invalid_name",
      "O nome da campanha é obrigatório.",
    );
  }

  if (name.length > config.maxCampaignNameLength) {
    throw new AppError(
      400,
      "invalid_name",
      "O nome da campanha excede o tamanho máximo.",
    );
  }

  if (!template) {
    throw new AppError(
      400,
      "invalid_template",
      "O template da campanha é obrigatório.",
    );
  }

  if (template.length > config.maxTemplateLength) {
    throw new AppError(
      400,
      "invalid_template",
      "O template da campanha excede o tamanho máximo.",
    );
  }

  // A lista precisa existir e respeitar o teto de contatos por campanha.
  if (!Array.isArray(input.contacts) || input.contacts.length === 0) {
    throw new AppError(400, "invalid_contacts", "Informe ao menos um contato.");
  }

  if (input.contacts.length > config.maxContactsPerCampaign) {
    throw new AppError(
      400,
      "invalid_contacts",
      "A campanha excede o limite de contatos.",
    );
  }

  // Descobre as {{variaveis}} do template e separa aceitos/rejeitados.
  // Linha ruim não impede a campanha: o cliente recebe o relatório.
  const requiredVariables = extractTemplateVariables(template);
  const { accepted, rejected } = classifyContacts(
    input.contacts,
    requiredVariables,
  );

  // Sem nenhum contato aproveitável, não há campanha.
  if (accepted.length === 0) {
    throw new AppError(
      400,
      "no_valid_contacts",
      "Nenhum contato válido foi encontrado.",
      {
        rejected,
      },
    );
  }

  // Grava a campanha em draft e os contatos aceitos. O envio só começa no POST /send.
  const campaign = await prisma.campaign.create({
    data: {
      name,
      template,
      contacts: {
        create: accepted.map((contact) => ({
          phone: contact.phone,
          variables: contact.variables,
        })),
      },
    },
    include: {
      contacts: {
        select: { id: true, phone: true, variables: true },
      },
    },
  });

  return {
    campaign: {
      id: campaign.id,
      name: campaign.name,
      template: campaign.template,
      status: campaign.status,
      createdAt: campaign.createdAt,
      contactsAccepted: campaign.contacts.length,
    },
    accepted: campaign.contacts,
    rejected,
  };
}

export async function getCampaign(id: string) {
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) {
    throw new AppError(404, "campaign_not_found", "Campanha não encontrada.");
  }

  // Conta quantas mensagens existem em cada status. É o acompanhamento pedido no teste.
  const grouped = await prisma.message.groupBy({
    by: ["status"],
    where: { campaignId: id },
    _count: { _all: true },
  });

  const totals = {
    pending: 0,
    sending: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    total: 0,
  };

  for (const row of grouped) {
    totals[row.status] = row._count._all;
    totals.total += row._count._all;
  }

  const contactsCount = await prisma.contact.count({
    where: { campaignId: id },
  });

  return {
    id: campaign.id,
    name: campaign.name,
    template: campaign.template,
    status: campaign.status,
    createdAt: campaign.createdAt,
    startedAt: campaign.startedAt,
    completedAt: campaign.completedAt,
    contactsCount,
    totals,
  };
}

export async function listCampaignMessages(
  campaignId: string,
  options: { status?: MessageStatus; page: number; pageSize: number },
) {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
  });
  if (!campaign) {
    throw new AppError(404, "campaign_not_found", "Campanha não encontrada.");
  }

  // Filtro opcional por status, ex: ?status=failed para ver o motivo de cada falha.
  const where: Prisma.MessageWhereInput = {
    campaignId,
    ...(options.status ? { status: options.status } : {}),
  };

  // Count e página na mesma transação, para o total bater com a lista.
  const [total, messages] = await prisma.$transaction([
    prisma.message.count({ where }),
    prisma.message.findMany({
      where,
      orderBy: { createdAt: "asc" },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      select: {
        id: true,
        phone: true,
        body: true,
        status: true,
        providerMessageId: true,
        failureReason: true,
        attemptCount: true,
        sentAt: true,
        deliveredAt: true,
        readAt: true,
        failedAt: true,
      },
    }),
  ]);

  return {
    data: messages,
    page: options.page,
    pageSize: options.pageSize,
    total,
  };
}

export async function startCampaign(id: string) {
  // Tudo dentro de uma transação: ou cria as mensagens e muda o status, ou nada.
  const result = await prisma.$transaction(
    async (tx) => {
      // Trava a campanha para o segundo start esperar e enxergar o status já alterado.
      await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${id} FOR UPDATE`;

      const campaign = await tx.campaign.findUnique({
        where: { id },
        include: { contacts: true },
      });

      if (!campaign) {
        throw new AppError(
          404,
          "campaign_not_found",
          "Campanha não encontrada.",
        );
      }

      if (campaign.contacts.length === 0) {
        throw new AppError(
          400,
          "no_valid_contacts",
          "A campanha não possui contatos válidos.",
        );
      }

      // A troca draft -> sending é condicional. Dois starts simultâneos: só um atualiza a linha.
      const started = await tx.campaign.updateMany({
        where: { id: campaign.id, status: CampaignStatus.draft },
        data: {
          status: CampaignStatus.sending,
          startedAt: new Date(),
        },
      });

      if (started.count === 0) {
        throw new AppError(
          409,
          "campaign_already_started",
          "O envio desta campanha já foi iniciado.",
        );
      }

      // Interpola o template agora. O worker envia o body já pronto.
      // Corpo vazio nasce failed, porque o provedor recusaria com 400 invalid_payload.
      const messages = campaign.contacts.map((contact) => {
        const variables = (contact.variables ?? {}) as Record<string, string>;
        const body = renderTemplate(campaign.template, variables).trim();
        return {
          campaignId: campaign.id,
          contactId: contact.id,
          phone: contact.phone,
          body,
          status:
            body.length === 0 ? MessageStatus.failed : MessageStatus.pending,
          failureReason: body.length === 0 ? "invalid_payload" : null,
          failedAt: body.length === 0 ? new Date() : null,
        };
      });

      await tx.message.createMany({ data: messages });

      const updated = await tx.campaign.findUniqueOrThrow({
        where: { id: campaign.id },
      });

      return {
        campaign: updated,
        queued: messages.filter((item) => item.status === "pending").length,
      };
    },
    { maxWait: 10000, timeout: 15000 },
  );

  // Se todos os corpos já nasceram failed, a campanha pode ir direto para completed.
  await refreshCampaignCompletion(id);

  return {
    id: result.campaign.id,
    status: result.campaign.status,
    startedAt: result.campaign.startedAt,
    queued: result.queued,
  };
}

// Chamado pelo start, pelo worker e pelo webhook.
// Quando não sobra pending/sending, a campanha vira completed.
export async function refreshCampaignCompletion(campaignId: string) {
  const remaining = await prisma.message.count({
    where: {
      campaignId,
      status: { in: TERMINAL_SEND_STATUSES },
    },
  });

  if (remaining === 0) {
    await prisma.campaign.updateMany({
      where: { id: campaignId, status: CampaignStatus.sending },
      data: { status: CampaignStatus.completed, completedAt: new Date() },
    });
  }
}
