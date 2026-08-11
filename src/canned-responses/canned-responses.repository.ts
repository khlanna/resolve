import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CannedResponse } from './canned-response.entity';

@Injectable()
export class CannedResponsesRepository {
  constructor(
    @InjectRepository(CannedResponse)
    private readonly repo: Repository<CannedResponse>,
  ) {}

  async findAll(): Promise<CannedResponse[]> {
    return this.repo.find({ order: { seq: 'ASC' } });
  }

  async findById(id: string): Promise<CannedResponse | null> {
    return this.repo.findOne({ where: { id } });
  }

  async save(cannedResponse: CannedResponse): Promise<CannedResponse> {
    return this.repo.save(cannedResponse);
  }
}
