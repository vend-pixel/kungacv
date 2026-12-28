import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class MobileListQueryDto {
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  perPage = 25;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  filter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sort?: string;

  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  order?: 'ASC' | 'DESC';

  @IsOptional()
  @IsString()
  @MaxLength(150)
  userId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  version?: string;

  @IsOptional()
  @IsDateString()
  @MaxLength(40)
  from?: string;

  @IsOptional()
  @IsDateString()
  @MaxLength(40)
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  action?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  targetPath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  actorUid?: string;
}

export class ConfirmMobileUserDeleteDto {
  @IsIn(['true'])
  confirm: string;
}

export class UpdateMobileConfigDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minSupportedVersionCode?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  recommendedVersionCode?: number;

  @IsOptional()
  @IsBoolean()
  directUpdaterEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  bugReportingEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  announcementTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  announcementBody?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  supportEmail?: string;
}

export class UpdateBugReportStatusDto {
  @IsIn(['submitted', 'triaged', 'resolved'])
  status: 'submitted' | 'triaged' | 'resolved';
}
