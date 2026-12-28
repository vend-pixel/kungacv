import { Module } from '@nestjs/common';

import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthGuard } from 'src/shared/guards/auth.guard';

import {
  AdminTemplateController,
  TemplateController,
} from './controllers/template.controller';

import { TemplateService } from './services/template.service';

@Module({
  imports: [
    ConfigModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get('jsonwebtoken.jwt_secret'),
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [TemplateController, AdminTemplateController],
  providers: [TemplateService, AuthGuard],
  exports: [TemplateService],
})
export class TemplateModule {}
