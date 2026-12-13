import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateSiteSettingsDto } from './settings.dto';

const FIELDS = [
  'mainPhone',
  'viberPhone',
  'whatsappPhone',
  'telegram',
  'extraContacts',
  'parcelDropoff',
  'companyName',
  'orgNumber',
  'companyAddress',
  'privacyEmail',
  'supportEmail',
] as const;
type Field = (typeof FIELDS)[number];
export type SiteSettings = Record<Field, string | null>;

const EMPTY: SiteSettings = Object.fromEntries(FIELDS.map((f) => [f, null])) as SiteSettings;

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  /** The public contact and company fields; nulls where nothing is set yet. */
  async get(): Promise<SiteSettings> {
    const row = await this.prisma.siteSettings.findUnique({ where: { id: 1 } });
    if (!row) return { ...EMPTY };
    return Object.fromEntries(FIELDS.map((f) => [f, row[f]])) as SiteSettings;
  }

  /** Sets the fields that were sent (null clears one); fields left out stay as they are. */
  async update(dto: UpdateSiteSettingsDto): Promise<SiteSettings> {
    const data: Partial<SiteSettings> = {};
    for (const f of FIELDS) if (dto[f] !== undefined) data[f] = dto[f] ?? null;
    await this.prisma.siteSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    return this.get();
  }
}
