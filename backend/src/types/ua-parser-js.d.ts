declare module 'ua-parser-js' {
  export class UAParser {
    constructor(userAgent: string);
    getBrowser(): {name?:string};
    getOS(): {name?:string};
    getDevice(): { type?: string };
  }
}
