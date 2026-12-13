import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { SettingsService } from './settings.service';
import { UpdateSiteSettingsDto } from './settings.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';

// Public: the web app reads contacts and company details for every page (server side, cached).
@Controller('settings')
export class SettingsController {
  constructor(private settings: SettingsService) {}

  @Get()
  async get() {
    return { data: await this.settings.get(), error: null };
  }
}

@SkipThrottle()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private settings: SettingsService) {}

  @Get()
  async get() {
    return { data: await this.settings.get(), error: null };
  }

  @Put()
  async update(@Body() dto: UpdateSiteSettingsDto) {
    return { data: await this.settings.update(dto), error: null };
  }
}
