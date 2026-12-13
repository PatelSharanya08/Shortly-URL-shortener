declare module 'ua-parser-js' {
  export class UAParser {
    constructor(userAgent: string);
    getDevice(): { type?: string };
  }
}
