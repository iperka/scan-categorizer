import {Helpers} from './helpers';
import {Query} from './query';
import {Unmatched} from './unmatched';

/* eslint-disable no-unused-vars */
export namespace ScanCategorizer {
  /**
   * Optional settings for a run.
   */
  export interface Options {
    /**
     * Language of the documents as a BCP 47 code, for example `de`. It helps
     * Google to recognize the text. The default is `en`.
     */
    language?: string;

    /**
     * Store that remembers files without a matching category, for example
     * `PropertiesService.getScriptProperties()`. These files are skipped until
     * the file, the conditions or the language change.
     *
     * The script that uses the library has to pass its own store. A store that
     * the library opens would be shared by everyone who uses the library.
     */
    rememberUnmatched?: GoogleAppsScript.Properties.Properties;
  }

  /**
   * Main entry point for the script.
   *
   * @author Michael Beutler
   * @param {Query.Category[]} categories Array of categories.
   * @param {string[]} src Array of source folder ID's.
   * @param {Options} options Optional settings.
   * @param {boolean} debug Flag to enable debug mode.
   * @return {void}
   */
  export const run = (
    categories: Query.Category[],
    src: string[],
    options: Options = {},
    debug: boolean = false,
  ): void => {
    // Validate the libraries that are used in the script.
    Helpers.validateLibraries();

    // Check if language is set and is valid.
    if (
      options.language !== undefined &&
      (typeof options.language !== 'string' || !options.language.trim())
    ) {
      throw new Error(
        "The language must be a language code, for example 'de'!",
      );
    }

    for (const category of categories) {
      // Check if conditions are valid.
      if (category.conditions.length <= 0) {
        throw new Error(
          `Category with name ${category.name} must have at least one condition!`,
        );
      }

      // Check if path is valid.
      if (category.path.length < 4) {
        throw new Error(
          `Category with name ${category.name} is invalid due to path length!`,
        );
      }

      // Check if rename is valid. The result of a rename function depends on the
      // file, so it is checked when the file is processed.
      if (
        typeof category.rename === 'string' &&
        !Helpers.isValidPdfFileName(category.rename)
      ) {
        throw new Error(
          `Category with name ${category.name} is invalid, every rename property must end with '.pdf' to be able to categorize it!`,
        );
      }

      // Check if priority is set and is valid.
      if (category.priority && typeof category.priority !== 'number') {
        throw new Error(
          `Category with name ${category.name} is invalid, priority must be a number!`,
        );
      }
    }

    // Open all source folders.
    const sourceFolders: GoogleAppsScript.Drive.Folder[] = [];
    for (const id of src) {
      try {
        sourceFolders.push(DriveApp.getFolderById(id));
      } catch (error) {
        Logger.log(
          'An error occurred while getting the source folder: ' + error,
        );
      }
    }

    if (sourceFolders.length !== src.length) {
      throw new Error(
        'One or more source folders are invalid or are not accessible! The script has been terminated.',
      );
    }

    const memory = options.rememberUnmatched
      ? Unmatched.open(
          options.rememberUnmatched,
          categories,
          options.language || Helpers.DEFAULT_LANGUAGE,
        )
      : null;

    // Get all PDF files.
    const sources = sourceFolders.map((folder) => ({
      folderId: folder.getId(),
      files: folder.getFilesByType('application/pdf'),
    }));

    // Iterate over all files in all source folders.
    const failures: string[] = [];
    sources.forEach(({folderId, files}) => {
      while (files.hasNext()) {
        const file = files.next();
        const name = file.getName();

        // One failing file must not stop the files after it.
        try {
          if (memory && memory.has(file, folderId)) {
            Logger.log(`Skipped ${name}, it matched no category before.`);
            continue;
          }

          Logger.log('Processing file: ' + name);
          const matched = processFile(file, categories, options, debug);
          if (memory && !matched) memory.add(file, folderId);
          Logger.log('Finished processing file: ' + name);
        } catch (error) {
          const message = error instanceof Error ? error.message : error;
          Logger.log(`Failed to process ${name}: ${message}`);
          failures.push(`${name}: ${message}`);
        }
      }
    });

    if (memory) memory.cleanUp(sources.map(({folderId}) => folderId));

    // Fail at the end so that Apps Script still reports the run as failed.
    if (failures.length > 0) {
      throw new Error(
        `${failures.length} file(s) could not be processed. ${failures.join('; ')}`,
      );
    }
  };

  /**
   * Extracts the text of a file and applies all matching categories.
   *
   * @param {GoogleAppsScript.Drive.File} file File to process.
   * @param {Query.Category[]} categories Array of categories.
   * @param {Options} options Optional settings.
   * @param {boolean} debug Flag to enable debug mode.
   * @return {boolean} True if a category matched, false otherwise.
   */
  const processFile = (
    file: GoogleAppsScript.Drive.File,
    categories: Query.Category[],
    options: Options,
    debug: boolean,
  ): boolean => {
    const text = Helpers.extractTextFromPDF(file, options);
    const words = text.split(' ');
    Logger.log('Found ' + words.length + ' words.');
    if (debug) {
      Logger.log('Extracted text: ' + text);
    }

    const matches = Query.classify(words, categories);

    // Check if the file matches any category.
    if (matches.length === 0) {
      // Handle missing category
      Logger.log(
        `The file ${file.getName()} doesn't match any configured category.`,
      );
      return false;
    }

    Logger.log('Matched categories: ' + matches.map((c) => c.name).join(', '));

    // Sort the matches by priority.
    const sorted = Query.sortMatchesByPriority(matches);

    // Renaming the file must not affect the categories that follow.
    const originalName = file.getName();
    const document = {...file, text, getName: () => originalName};

    // Handle first category matched.
    Logger.log('Apply category: ' + sorted[0].name);
    handleMatch(document, sorted[0]);

    if (sorted.length > 1) {
      for (let i = 1; i < sorted.length; i++) {
        const category = sorted[i];

        // Check if category allows for secondary categorization.
        if (!category.allowSecondary) {
          Logger.log(
            `Category ${category.name} is not allowed to be a secondary category and will be skipped.`,
          );

          // Skip
          continue;
        }

        Logger.log('Creating shortcuts for category: ' + category.name);
        handleMatch(document, category, true);
      }
    }

    return true;
  };

  /**
   * Returns the date from the file name. Falls back to the creation date when
   * the name has no valid date or more than one date.
   *
   * @param {GoogleAppsScript.Drive.File} file File to get the date for.
   * @return {Date} Date of the document.
   */
  const getDocumentDate = (file: GoogleAppsScript.Drive.File): Date => {
    const name = file.getName();
    const dates = name.match(/[1-2][0-9]{3}-[0-1][0-9]-[0-3][0-9]/g) || [];
    const date =
      dates.length === 1 ? Helpers.extractDateFromFileName(name) : null;

    if (date) {
      Logger.log('Date found in file name: ' + date);
      return date;
    }
    return new Date(file.getDateCreated().getTime());
  };

  const handleMatch = (
    file: GoogleAppsScript.Drive.File & {text: string},
    category: Query.Category,
    onlyShortcut?: boolean,
  ) => {
    const date = getDocumentDate(file);

    // Check if custom name is defined.
    const name =
      category.rename !== undefined
        ? typeof category.rename === 'string'
          ? Helpers.populate(category.rename, date)
          : category.rename({...file})
        : file.getName();

    if (!Helpers.isValidPdfFileName(name)) {
      throw new Error(
        "The file name must end with '.pdf' to be able to categorize it!",
      );
    }

    if (onlyShortcut) {
      Helpers.createShortcut(
        file.getId(),
        name,
        Helpers.populate(category.path, date),
      );
    } else {
      file.setName(name);
      file.moveTo(
        Helpers.getOrCreateFolder(Helpers.populate(category.path, date)),
      );
      Logger.log(`Moved ${name} to ${Helpers.populate(category.path, date)}.`);
    }

    if (category.shortcuts) {
      category.shortcuts.forEach((shortcut) =>
        Helpers.createShortcut(
          file.getId(),
          name,
          Helpers.populate(shortcut, date),
        ),
      );
    }
  };
}
