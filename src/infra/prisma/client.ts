// Cliente único do Prisma. API, worker e testes importam daqui.
// A URL vem de DATABASE_URL.

import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();
