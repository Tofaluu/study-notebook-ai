// Prints lecture.html to the PDF the demo notebook opens. Run after editing the lecture: node demo-lecture/build.mjs
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' });
const page = await browser.newPage();
await page.goto(new URL('lecture.html', import.meta.url).href);
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: fileURLToPath(new URL('../public/demo-lecture.pdf', import.meta.url)), preferCSSPageSize: true, printBackground: true });
await browser.close();
