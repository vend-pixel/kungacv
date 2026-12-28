// THIRD PARTY IMPORTS
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { ConfigModule } from '@nestjs/config';

// INNER IMPORTS
import appConfig, { validateEnvironment } from 'config/app.config';
import { UserModule } from './modules/user/user.module';
import { AuthModule } from './modules/auth/auth.module';
import { AdminModule } from './modules/admin/admin.module';
import { SubscriptionModule } from './modules/subscription/subscription.module';
import { PurchaseModule } from './modules/purchase/purchase.module';
import { PaymentModule } from './modules/payment/payment.module';
import { ResumeModule } from './modules/resume/resume.module';
import { HealthController } from './health.controller';
import { RateLimitGuard } from './shared/guards/rate-limit.guard';
import { MediaModule } from './modules/media/media.module';
import { TemplateModule } from './modules/template/template.module';
import { FirebaseModule } from './modules/firebase/firebase.module';

@Module({
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: RateLimitGuard }],
  imports: [
    ConfigModule.forRoot({
      load: [appConfig],
      isGlobal: true,
      validate: validateEnvironment,
    }),

    UserModule,
    AuthModule,
    AdminModule,
    SubscriptionModule,
    PurchaseModule,
    PaymentModule,
    ResumeModule,
    MediaModule,
    TemplateModule,
    FirebaseModule,
  ],
})
export class AppModule {}
