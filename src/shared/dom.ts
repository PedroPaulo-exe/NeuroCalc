/** atalho para document.querySelector, já tipado como HTMLElement */
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
