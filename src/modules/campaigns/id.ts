// Valida o id da campanha antes de consultar o banco.
// UUID malformado é pedido inválido (400). UUID bem formado e inexistente continua 404.

import { AppError } from '../../lib/errors';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertCampaignId(id: string): string {
  if (!UUID_PATTERN.test(id)) {
    throw new AppError(400, 'invalid_campaign_id', 'O id da campanha é inválido.');
  }
  return id;
}
