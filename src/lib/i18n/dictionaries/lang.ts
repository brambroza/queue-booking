import { defineDictionary } from '@/lib/i18n/dictionary';

/** Texts of the language switch itself. */
export const langDictionary = defineDictionary(
  'lang',
  {
    switch: 'เปลี่ยนภาษา',
    current: 'ภาษา: {name}',
    th: 'ไทย',
    en: 'English',
  },
  {
    switch: 'Change language',
    current: 'Language: {name}',
    th: 'ไทย',
    en: 'English',
  },
);
