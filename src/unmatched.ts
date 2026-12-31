import {Query} from './query';

/* eslint-disable no-unused-vars */
/**
 * Remembers files that match no category, so that later runs can skip them.
 */
export namespace Unmatched {
  const KEY_PREFIX = 'scan-categorizer:';

  /**
   * Increase this when the matching rules change, so that files are checked
   * again after an update.
   */
  const MATCHING_VERSION = 1;

  export interface Memory {
    /** Checks if the file was unmatched before and nothing changed since. */
    has(file: GoogleAppsScript.Drive.File, folderId: string): boolean;

    /** Remembers an unmatched file. */
    add(file: GoogleAppsScript.Drive.File, folderId: string): void;

    /** Forgets files that are no longer unmatched files in the folders. */
    cleanUp(folderIds: string[]): void;
  }

  /**
   * Creates a short value that changes when files need to be checked again.
   *
   * @param {Query.Category[]} categories Array of categories.
   * @param {string} language Language used to recognize the text.
   * @return {string} Hash of the settings.
   */
  const hashSettings = (
    categories: Query.Category[],
    language: string,
  ): string => {
    const conditions = categories.map((category) =>
      category.conditions.map(({type, values}) => [
        type,
        ...values.map((v) => [
          typeof v === 'string' ? 'text' : 'regexp',
          `${v}`,
        ]),
      ]),
    );
    return Utilities.base64Encode(
      Utilities.computeDigest(
        Utilities.DigestAlgorithm.MD5,
        JSON.stringify([MATCHING_VERSION, language, conditions]),
        Utilities.Charset.UTF_8,
      ),
    );
  };

  /**
   * Opens the memory. Problems with the store are only logged, because files
   * can still be categorized without it.
   *
   * @param {GoogleAppsScript.Properties.Properties} store Store to use.
   * @param {Query.Category[]} categories Array of categories.
   * @param {string} language Language used to recognize the text.
   * @return {Memory} Memory for unmatched files.
   */
  export const open = (
    store: GoogleAppsScript.Properties.Properties,
    categories: Query.Category[],
    language: string,
  ): Memory => {
    const attempt = (action: () => void) => {
      try {
        action();
      } catch (error) {
        Logger.log('Could not use the store for unmatched files: ' + error);
      }
    };

    let entries: {[key: string]: string} = {};
    attempt(() => (entries = store.getProperties()));

    const settings = hashSettings(categories, language);
    const current = new Set<string>();

    const getKey = (file: GoogleAppsScript.Drive.File) =>
      KEY_PREFIX + file.getId();
    const getValue = (file: GoogleAppsScript.Drive.File, folderId: string) =>
      [folderId, file.getLastUpdated().getTime(), settings].join('|');

    return {
      has: (file, folderId) => {
        const key = getKey(file);
        if (entries[key] !== getValue(file, folderId)) return false;
        current.add(key);
        return true;
      },
      add: (file, folderId) => {
        const key = getKey(file);
        current.add(key);
        attempt(() => store.setProperty(key, getValue(file, folderId)));
      },
      cleanUp: (folderIds) => {
        for (const key of Object.keys(entries)) {
          if (!key.startsWith(KEY_PREFIX) || current.has(key)) continue;
          if (!folderIds.includes(entries[key].split('|')[0])) continue;
          attempt(() => store.deleteProperty(key));
        }
      },
    };
  };
}
