import { Body, Controller, Headers, HttpCode, Logger, NotFoundException, Post } from '@nestjs/common';
import { TelegramBotService } from './telegram-bot.service';

// Telegram's webhook for the staff bot. Public route, so it is guarded by the secret header
// Telegram sends back (set in setWebhook); without it the route pretends not to exist.
@Controller('telegram')
export class TelegramController {
  private readonly logger = new Logger(TelegramController.name);

  constructor(private bot: TelegramBotService) {}

  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @Body() update: Record<string, unknown>,
  ) {
    // Same shape as Nest's own 404 for an unknown route.
    if (!this.bot.checkSecret(secret)) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Cannot POST /api/telegram/webhook' });
    }
    // Always 200: an error status makes Telegram redeliver the same update again and again.
    await this.bot.handleUpdate(update).catch((err: unknown) =>
      this.logger.error(`Telegram update failed: ${err instanceof Error ? err.message : err}`),
    );
    return { ok: true };
  }
}
