import { z } from "zod";

export const updateAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export const deleteAccountSchema = z
  .object({
    confirmation_phrase: z.literal("DELETE MY ACCOUNT", {
      errorMap: () => ({ message: 'Must type exact confirmation phrase "DELETE MY ACCOUNT"' }),
    }),
  })
  .strict();
