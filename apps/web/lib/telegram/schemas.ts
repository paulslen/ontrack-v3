import { z } from "zod"

/** The parts of a Telegram Bot API Update the webhook uses */
export const TelegramUpdateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      message_id: z.number(),
      chat: z.object({ id: z.number() }),
      text: z.string().optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      message: z
        .object({
          message_id: z.number(),
          chat: z.object({ id: z.number() }),
        })
        .optional(),
    })
    .optional(),
})
export type TelegramUpdate = z.infer<typeof TelegramUpdateSchema>
