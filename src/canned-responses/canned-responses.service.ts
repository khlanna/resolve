import { BadRequestException, Injectable } from '@nestjs/common';
import { CannedResponsesRepository } from './canned-responses.repository';
import { CannedResponse } from './canned-response.entity';
import { newId } from '../common/ids';

@Injectable()
export class CannedResponsesService {
  constructor(private readonly cannedResponses: CannedResponsesRepository) {}

  async create(input: { name?: string; body?: string }): Promise<CannedResponse> {
    if (!input.name?.trim()) {
      throw new BadRequestException('name must be a non-empty string');
    }
    if (!input.body?.trim()) {
      throw new BadRequestException('body must be a non-empty string');
    }
    const now = new Date().toISOString();
    const cannedResponse = new CannedResponse();
    cannedResponse.id = newId('cnd');
    cannedResponse.name = input.name.trim();
    cannedResponse.body = input.body.trim();
    cannedResponse.createdAt = now;
    cannedResponse.updatedAt = now;

    return this.cannedResponses.save(cannedResponse);
  }

  async findAll(): Promise<CannedResponse[]> {
    return this.cannedResponses.findAll();
  }
}
