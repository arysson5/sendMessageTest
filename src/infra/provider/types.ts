// Contrato do provedor de mensagens.
// O fakeProvider.js segue este formato: sendMessage({ to, body }).

export type ProviderSendInput = {
  to: string;
  body: string;
};

export type ProviderSendResult = {
  providerMessageId: string;
};

export type MessageProvider = {
  sendMessage(input: ProviderSendInput): Promise<ProviderSendResult>;
};

// O fake provider lança Error com status 400 (definitivo) ou 503 (temporário).
export type ProviderFailure = Error & {
  status?: number;
};
