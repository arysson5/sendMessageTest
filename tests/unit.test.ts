// Testes unitários: telefone, template, classificação, máquina de estados e backoff.
// Não sobem HTTP nem banco.

import { describe, expect, it } from 'vitest';
import { classifyContacts } from '../src/modules/campaigns/contacts';
import { normalizePhone } from '../src/modules/campaigns/phone';
import { extractTemplateVariables, renderTemplate } from '../src/modules/campaigns/template';
import { backoffDelayMs, resolveNextStatus } from '../src/modules/messages/state';

describe('normalização de telefone', () => {
  it('aceita telefone formatado e remove máscara', () => {
    expect(normalizePhone('+55 11 98888-1111')).toEqual({ ok: true, phone: '5511988881111' });
  });

  it('rejeita telefone terminado em 0000', () => {
    expect(normalizePhone('5511988880000')).toEqual({ ok: false, reason: 'invalid_number' });
  });

  it('rejeita telefone ausente', () => {
    expect(normalizePhone('')).toEqual({ ok: false, reason: 'missing_phone' });
  });
});

describe('template', () => {
  it('extrai variáveis e interpola o texto', () => {
    const template = 'Olá {{nome}}, seu pedido {{pedido}} saiu para entrega.';
    expect(extractTemplateVariables(template)).toEqual(['nome', 'pedido']);
    expect(renderTemplate(template, { nome: 'Ana', pedido: '99' })).toBe(
      'Olá Ana, seu pedido 99 saiu para entrega.',
    );
  });
});

describe('classificação de contatos', () => {
  // A campanha aceita o primeiro válido e rejeita duplicado, curto, 0000 e sem variável.
  it('rejeita inválidos, duplicados e sem variável', () => {
    const result = classifyContacts(
      [
        { phone: '5511988881111', variables: { nome: 'Ana', pedido: '1' } },
        { phone: '5511988881111', variables: { nome: 'Ana 2', pedido: '2' } },
        { phone: '123', variables: { nome: 'X', pedido: '3' } },
        { phone: '5511988880000', variables: { nome: 'Y', pedido: '4' } },
        { phone: '5511988883333', variables: { nome: 'Lia' } },
      ],
      ['nome', 'pedido'],
    );

    expect(result.accepted).toHaveLength(1);
    expect(result.rejected.map((item) => item.reason)).toEqual([
      'duplicate_phone',
      'invalid_phone',
      'invalid_number',
      'missing_variable',
    ]);
  });

  it('rejeita linha malformada, variables inválidas e valor inutilizável', () => {
    const result = classifyContacts(
      [
        'linha solta',
        { phone: '5511988881111', variables: ['nome'] },
        { phone: '5511988882222', variables: { nome: { primeiro: 'Ana' }, pedido: '1' } },
        { phone: '5511988883333', variables: { nome: 'Lia', pedido: '2' } },
      ],
      ['nome', 'pedido'],
    );

    expect(result.accepted).toHaveLength(1);
    expect(result.rejected.map((item) => item.reason)).toEqual([
      'invalid_contact',
      'invalid_variables',
      'invalid_variable',
    ]);
  });
});

describe('máquina de estados', () => {
  // read pode chegar antes de delivered; evento atrasado não rebaixa; failed vale em sent.
  it('não rebaixa status e aceita read antes de delivered', () => {
    expect(resolveNextStatus('sent', 'read')).toBe('read');
    expect(resolveNextStatus('read', 'delivered')).toBeNull();
    expect(resolveNextStatus('delivered', 'failed')).toBeNull();
    expect(resolveNextStatus('sent', 'failed')).toBe('failed');
    expect(resolveNextStatus('pending', 'delivered')).toBeNull();
    expect(resolveNextStatus('sending', 'read')).toBeNull();
  });

  it('calcula backoff exponencial', () => {
    expect(backoffDelayMs(1, 1000)).toBe(1000);
    expect(backoffDelayMs(2, 1000)).toBe(2000);
    expect(backoffDelayMs(5, 1000)).toBe(16000);
  });
});
