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

export type ProviderFailure = Error & {
  status?: number;
};
