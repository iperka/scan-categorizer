/* eslint-disable no-unused-vars */
import {ScanCategorizer} from './categorizer';
import {Helpers} from './helpers';
import {Query} from './query';

/**
 * Categorizes all files in the given directories based on given categories.
 *
 * @author Michael Beutler
 * @param {Query.Category[]} categories Array of categories.
 * @param {string[]} src Array of source folder ID's.
 * @param {ScanCategorizer.Options} options Optional settings.
 */
function categorize(
  categories: Query.Category[],
  src: string[],
  options?: ScanCategorizer.Options,
): void {
  // Check if categories are valid.
  if (!categories || categories.length < 1) {
    throw new Error(
      'Categories is not defined. The script will be terminated.',
    );
  }

  // Check if source folders are valid.
  if (!src || categories.length < 1) {
    throw new Error('Source is not defined. The script will be terminated.');
  }

  Logger.log('Categorizing...');
  ScanCategorizer.run(categories, src, options);
  Logger.log('Categorizing done.');
}

/**
 * Shortcut function to build and conditions.
 *
 * @author Michael Beutler
 * @param {string[]} values Array of strings or regexes.
 * @return {Query.Condition} And condition object.
 */
function and(...values: (string | RegExp)[]): Query.Condition {
  return Query.and(...values);
}

/**
 * Shortcut function to build or conditions.
 *
 * @author Michael Beutler
 * @param {string[]} values Array of strings or regexes.
 * @return {Query.Condition} Or condition object.
 */
function or(...values: (string | RegExp)[]): Query.Condition {
  return Query.or(...values);
}

/**
 * Checks if a path can be used for a category.
 *
 * @param {string} path Path to check.
 * @return {boolean} True if the path is valid, false otherwise.
 */
function isValidPath(path: string): boolean {
  return Helpers.isValidPath(path);
}

/**
 * Checks if a file name has a PDF extension.
 *
 * @param {string} fileName File name to check.
 * @return {boolean} True if the file name ends with .pdf, false otherwise.
 */
function isValidPdfFileName(fileName: string): boolean {
  return Helpers.isValidPdfFileName(fileName);
}

/**
 * Replaces invalid characters in a file name and adds the PDF extension.
 *
 * @param {string} fileName File name to clean.
 * @return {string} Cleaned file name.
 */
function sanitizeFileName(fileName: string): string {
  return Helpers.sanitizeFileName(fileName);
}

/**
 * Formats a date as YYYY-MM-DD.
 *
 * @param {Date} date Date to format. The default is today.
 * @return {string} Formatted date.
 */
function formatDate(date?: Date): string {
  return Helpers.formatDate(date);
}

/**
 * Reads a date in YYYY-MM-DD format from a file name.
 *
 * @param {string} fileName File name to read.
 * @return {Date | null} Date, or null if there is no valid date.
 */
function extractDateFromFileName(fileName: string): Date | null {
  return Helpers.extractDateFromFileName(fileName);
}
