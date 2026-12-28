// Entry point of the website: the shared app, with the look of the front page. The phone app starts in
// src/native/main.ts.
import '../main';
import './website.css';
import { keepWebsiteUpToDate } from '../utils/appUpdate';

keepWebsiteUpToDate();
// Not needed for the first screen
void import('./fonts').catch(() => {});
