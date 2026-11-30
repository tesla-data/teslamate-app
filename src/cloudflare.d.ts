declare module 'cloudflare:workers' {
  export const env: {
    TESLAMATE_STORE: import('@cloudflare/workers-types').R2Bucket;
  };
}
