import { prisma } from '../../infra/prisma/client';
import { AppError } from '../../lib/errors';
import { classifyContacts, IncomingContact } from './contacts';
import { extractTemplateVariables } from './template';

export type CreateCampaignInput = {
  name: string;
  template: string;
  contacts: IncomingContact[];
};

export async function createCampaign(input: CreateCampaignInput) {
  const name = input.name.trim();
  const template = input.template.trim();

  if (!name) {
    throw new AppError(400, 'invalid_name', 'O nome da campanha é obrigatório.');
  }

  if (!template) {
    throw new AppError(400, 'invalid_template', 'O template da campanha é obrigatório.');
  }

  if (!Array.isArray(input.contacts) || input.contacts.length === 0) {
    throw new AppError(400, 'invalid_contacts', 'Informe ao menos um contato.');
  }

  const requiredVariables = extractTemplateVariables(template);
  const { accepted, rejected } = classifyContacts(input.contacts, requiredVariables);

  if (accepted.length === 0) {
    throw new AppError(400, 'no_valid_contacts', 'Nenhum contato válido foi encontrado.', {
      rejected,
    });
  }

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
