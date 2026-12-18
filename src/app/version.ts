declare const __APP_VERSION__: string | undefined;

/** The version in package.json, stamped in at build time. 'dev' when run from somewhere that does not stamp it. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
