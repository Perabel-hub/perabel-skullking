import { runWorker, type TableRoom } from '@perabel-hub/game-core';
import { execute } from './skullking/skullking.js';

await runWorker<TableRoom>('skullking', execute);
