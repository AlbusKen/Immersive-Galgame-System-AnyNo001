// 生存版禁用桩：my-phone、phone-*、storm-phone、spam-sms 等手机模块。
import { featureDisabled } from './feature-disabled.js';

export const PHONE_CASE_DEFAULT = 'none';
export const STORM_STYLE_TEXT = '';
export const SPAM_SMS_STYLE_TEXT = '';

export function myPhoneOf() { return { enabled: false, caseStyle: PHONE_CASE_DEFAULT }; }
export function normalizeMyPhone() { return { enabled: false, caseStyle: PHONE_CASE_DEFAULT }; }
export function normalizePhoneWallpaper() { return ''; }
export function applyPhoneLook() { return featureDisabled(); }
export function renderMyPhoneFields() { return ''; }
export function storyClock() { return ''; }
export function spamAllowed() { return false; }
export function spamBrandColor() { return ''; }
export function spamKindOf() { return ''; }
export function applySpamCard() { return featureDisabled(); }
