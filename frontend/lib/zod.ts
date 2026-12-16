import { z } from "zod";

// Zod's faster mode builds code while running, which our Content-Security-Policy forbids.
z.config({ jitless: true });

export { z };
