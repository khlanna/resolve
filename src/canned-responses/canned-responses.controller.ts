import { Body, Controller, Get, Post } from '@nestjs/common';
import { CannedResponsesService } from './canned-responses.service';

@Controller('canned-responses')
export class CannedResponsesController {
  constructor(private readonly cannedResponsesService: CannedResponsesService) {}

  @Post()
  create(@Body() body: Record<string, unknown>) {
    return this.cannedResponsesService.create(body as never);
  }

  @Get()
  findAll() {
    return this.cannedResponsesService.findAll();
  }
}
