import { onRequest } from 'firebase-functions/v2/https';
import { app } from '../apps/api/src/index.js';

export const api = onRequest({ region: 'us-central1', cors: true }, app);
