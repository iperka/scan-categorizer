/* eslint-disable no-unused-vars */
import {ScanCategorizer} from './categorizer';
import {Query} from './query';

/**
 * Categorizes all files in the given directories based on given categories.
 *
 * @author Michael Beutler
 * @param {Query.Category[]} categories Array of categories.
 * @param {string[]} src Array of source folder ID's.
 */
function categorize(categories: Query.Category[], src: string[]): void {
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
  ScanCategorizer.run(categories, src);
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
