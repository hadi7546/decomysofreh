"use client"

import { createContext, useContext } from "react"
import { HeaderBrand } from "@/components/header-brand"
import { fa } from "@/lib/format"
import { humanSize } from "@/lib/catalog"

export const GuestEnglish = createContext(false)

const translations: Record<string, string> = {
  "این لینک هدیه معتبر نیست.": "This gift link is invalid.",
  "این هدیه قبلاً روی یه سفره چیده شده.": "This gift has already been placed.",
  "این لینک هدیه لغو شده.": "This gift link was revoked.",
  "مهلت این لینک هدیه تموم شده.": "This gift link has expired.",
  "اینترنت قطع شد، دوباره امتحان کن.": "Connection lost. Please try again.",
  "اونجا جا نبود، یه کم جابه‌جاش کردم.": "That spot was taken, so we moved your item slightly.",
  "سفره‌مو بچین": "DecoMySofreh",
  "سفره‌ی یلدای": "Yalda table for",
  "بکشش و جایی که دوست داری بذارش.": "Drag your item to the spot you like.",
  "اسم‌هاشون رو توی سفره می‌بینی.": "You can see their names on the table.",
  "هنوز کسی چیزی نچیده. اولی تو باش.": "Be the first to add something to the table.",
  "بکشش و جایی که دوست داری رو این سفره بذارش. لازم نیست پولی بدی.": "Drag it onto the table. It’s already paid for.",
  "بیخیال": "Cancel",
  "آخرین سفره": "Latest table",
  "سفرهٔ": "Table",
  "از": "of",
  "صفحه‌های قبلی، پایین‌تر همین صفحه‌ان.": "Scroll down for earlier tables.",
  "چی می‌ذاری؟": "What would you like to add?",
  "چیدنی‌ت حذف بشه؟": "Remove your item?",
  "چیزی که گذاشتی با پیامت برای همیشه پاک می‌شه و برنمی‌گرده. بعدش می‌تونی دوباره یه چیز دیگه بچینی.": "Your item and message will be permanently deleted. You can then place another item.",
  "پیامت از غروب ۳۰ آذر، شب یلدا، براش باز می‌شه. یه سفره بنداز تا دوستات برات بچیننش.": "Your message unlocks at sunset on Yalda Night. Create your own table and invite friends to decorate it.",
  "سفره خودتو بنداز": "Create your own table (Persian)",
  "یه چیزی دیگه بذار": "Add another item",
  "ویرایش نامه‌ام": "Edit my message",
  "جابه‌جاش کن": "Move my item",
  "ثانیه": "seconds",
  "حذف چیدنی‌ام": "Remove my item",
  "همین‌جا خوبه": "Place here",
  "عوضش کن": "Change item",
  "تو قبلا به چیدن این سفره کمک کردی! سفره‌های دیگه‌ای رو پیدا کن.": "You’ve already added something to this table.",
  "یه چیزی بذار روی سفره": "Add an item",
  "فقط عکس می‌تونی ضمیمه کنی.": "Please attach an image only.",
  "عکس باید کمتر از ۱ مگابایت باشه.": "Choose an image under 1 MB.",
  "صدا بیشتر از ۱ مگابایت شد.": "The recording exceeded 1 MB.",
  "این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه.": "This browser doesn’t support audio recording.",
  "دسترسی به میکروفون رد شده. تو تنظیمات مرورگر، برای این سایت میکروفون رو فعال کن.": "Allow microphone access in your browser settings.",
  "میکروفونی پیدا نشد.": "No microphone found.",
  "به میکروفون دسترسی ندادید.": "Microphone access denied.",
  "صدای ضبط‌شده معتبر نیست. دوباره ضبط کن.": "Invalid recording. Please record again.",
  "یه عکس ضمیمه کن (اختیاری)": "Attach a photo (optional)",
  "برداشتن عکس": "Remove photo",
  "انتخاب عکس": "Choose photo",
  "فقط عکس، حداکثر ۱ مگابایت.": "Images only, up to 1 MB.",
  "یه پیام صوتی هم بذار (اختیاری)": "Add a voice message (optional)",
  "در حال ضبط ·": "Recording ·",
  "ثانیه ·": "sec ·",
  "توقف": "Stop",
  "دوباره ضبط کن": "Record again",
  "ضبط صدا": "Record audio",
  "در این مرورگر حداکثر ۳۰ ثانیه.": "Up to 30 seconds in this browser.",
  "حداکثر ۱ مگابایت، حدود ۸ دقیقه.": "Up to 1 MB, about 8 minutes.",
  "کوچک کردن فرم": "Collapse form",
  "بزرگ کردن فرم": "Expand form",
  "یه پیام برای": "A message for",
  "پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود": "Your message stays locked until sunset on Yalda Night. Only",
  "می‌خونه‌اش.": "can read it.",
  "اسمت": "Your name",
  "پیامت": "Your message",
  "فال حافظ برای": "A Hafez poem for",
  "برداشتن فال": "Remove poem",
  "فال حافظ بگیر": "Draw a Hafez poem (Persian)",
  "بذار روی سفره": "Place on table",
  "فال حافظ": "A poem by Hafez",
  "باشه": "OK",
  "چیدنی‌های معمولی": "Free items",
  "یه پیام بنویس.": "Write a message.",
  "نامه‌ات ویرایش شد.": "Message updated.",
  "پیام صوتی": "Voice message",
  "· جای صدای قبلی رو می‌گیره": "· Replaces your previous recording",
  "حذف صدای تازه": "Remove new recording",
  "پیام صوتی‌ات حذف می‌شه.": "Your voice message will be removed.",
  "نگهش دار": "Keep it",
  "یه پیام صوتی گذاشتی.": "You’ve added a voice message.",
  "حذف صدا": "Remove recording",
  "عکس ضمیمه": "Attached photo",
  "جای عکس قبلی رو می‌گیره.": "Replaces your previous photo.",
  "عکس ضمیمه‌ات حذف می‌شه.": "Your photo will be removed.",
  "یه عکس ضمیمه کردی.": "You’ve attached a photo.",
  "حذف عکس": "Remove photo",
  "به نامه‌ات اضافه کن": "Add to your message",
  "هرچی می‌خوای به نامه‌ات اضافه کن…": "Write more here…",
  "متن قبلی نامه‌ات روی این گوشی نیست؛ چیزی که اینجا بنویسی به آخر نامه‌ات اضافه می‌شه و قبلی پاک نمی‌شه.": "Your original message isn’t on this device. Anything you write here will be added to it.",
  "تا شب یلدا که نامه‌ها باز بشن می‌تونی ویرایشش کنی.": "You can edit your message until Yalda Night.",
  "ذخیره کن": "Save",
  "حذف نشد، دوباره امتحان کن.": "Couldn’t remove the item. Try again.",
  "چیدنی‌ت حذف شد. می‌تونی دوباره بچینی.": "Item removed. You can add another one.",
  "نه، نگهش دار": "Keep it",
  "آره، حذف کن": "Yes, remove it",
  "چیدنی‌ت با پیامت برای همیشه پاک می‌شه و برنمی‌گرده.": "Your item and message will be permanently deleted.",
  "دونیت به سایت": "Donate",
  "سفره بار نشد": "Couldn’t load the table",
  "تلاش دوباره": "Try again",
  "دیوان حافظ": "Divan of Hafez",
  "دیوان ورق می‌خورد…": "Turning the pages…",
  "حافظ،": "Hafez,",
  "، از گنجور": ", via Ganjoor",
  "تفسیر": "Interpretation",
  "بیشتر": "More",
  "قاچ هندونه": "Watermelon slice",
  "انار": "Pomegranate",
  "آجیل": "Mixed nuts",
  "ظرف آجیل": "Bowl of nuts",
  "خرمالو": "Persimmon",
  "لبو داغ": "Hot beetroot",
  "شمع و شمعدون": "Candlestick",
  "چای و سماور": "Tea and samovar",
  "چای کمرباریک": "Tea glass",
  "دیوان حافظ (فال)": "Divan of Hafez",
  "شیرینی": "Pastries",
  "باسلوق": "Baslogh",
  "مسقطی": "Masghati",
  "کدو حلوایی پخته": "Roasted pumpkin",
  "پارچه ترمه": "Termeh cloth",
  "قندون شکلات": "Chocolates",
  "انار طلایی": "Golden pomegranate",
  "گل و گلدون": "Flower vase"
}

function translate(text: string) {
  const key = text.trim()
  return text.replace(key, translations[key] ?? key)
}

const persian = { en: false, t: (text: string) => text, number: fa, size: humanSize }
const english = {
  en: true,
  t: translate,
  number: (n: number) => n.toLocaleString("en-US"),
  size: (n: number) => n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB",
}

export function useGuestLanguage() {
  return useContext(GuestEnglish) ? english : persian
}

export function GuestBrand() {
  const { t, en } = useGuestLanguage()
  return <HeaderBrand englishName={en ? t("سفره‌مو بچین") : undefined} />
}
