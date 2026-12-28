// THIRD PARTY IMPORTS
import { JwtModule } from '@nestjs/jwt';
import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';

// INNER IMPORTS
import { AdminService } from './services/admin.service';
import { UserModule } from 'src/modules/user/user.module';
import { AuthModule } from 'src/modules/auth/auth.module';
import { AdminController } from './controllers/admin.controller';
import { AdminDashboardController } from './controllers/admin-dashboard.controller';
import { MobileAdminController } from './mobile/mobile-admin.controller';
import { AdminDashboardService } from './services/admin-dashboard.service';
import { MobileAdminService } from './mobile/mobile-admin.service';
import { MobileAuditService } from './mobile/mobile-audit.service';
import { AuthGuard } from 'src/shared/guards/auth.guard';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        return {
          secret: configService.get('jsonwebtoken.jwt_secret'),
          signOptions: { expiresIn: '30d' },
        };
      },
      inject: [ConfigService],
    }),
    UserModule,
    AuthModule,
  ],
  controllers: [
    AdminController,
    AdminDashboardController,
    MobileAdminController,
  ],
  providers: [
    AdminService,
    AdminDashboardService,
    MobileAdminService,
    MobileAuditService,
    AuthGuard,
  ],
})
export class AdminModule {}
