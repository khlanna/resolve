import { Controller, Get } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';

const pkg = JSON.parse(
  readFileSync(join(__dirname, '../../package.json'), 'utf8'),
);

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      service: pkg.name,
      version: pkg.version,
      uptime: process.uptime(),
    };
  }
}
