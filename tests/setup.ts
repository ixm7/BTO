import { beforeEach } from 'vitest';
import { resetRequestGuard } from '../src/directory/github';

/* The request guard remembers for the whole page; each test is a fresh page. */
beforeEach(() => resetRequestGuard());
