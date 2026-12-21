// Erro de negócio da API. As rotas e os services lançam AppError;
// o error-handler transforma isso em HTTP { error, message, details }.

export class AppError extends Error {
  constructor(
    public readonly statusCode: number, // 400, 404, 409...
    public readonly code: string, // código estável, ex: campaign_not_found
    message: string, // texto para o cliente
    public readonly details?: unknown, // informação extra, ex: lista de rejeitados
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
