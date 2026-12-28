// THIRD PARTY IMPORTS
import { Module } from '@nestjs/common';

// INNER IMPORTS
import { UserService } from './services/user.service';
import { UserController } from './controllers/user.controller';

@Module({
  providers: [UserService],
  controllers: [UserController],
  exports: [UserService],
})
export class UserModule {}
