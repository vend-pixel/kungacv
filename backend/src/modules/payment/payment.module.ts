// THIRD PARTY IMPORTS
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';

// INNER IMPORTS
import { PaymentController } from './controllers/payment.controller';
import { AdminPaymentController } from './controllers/admin-payment.controller';
import { AuthGuard } from 'src/shared/guards/auth.guard';
import { PaymentService } from './services/payment.service';
import { PayChanguService } from './services/paychangu.service';

@Module({
  imports: [
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: '30d' },
    }),
  ],
  controllers: [PaymentController, AdminPaymentController],
  providers: [PaymentService, PayChanguService, AuthGuard],
})
export class PaymentModule {}
