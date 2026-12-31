import {Helpers} from './helpers';
import {Query} from './query';

/* eslint-disable no-unused-vars */
export namespace ScanCategorizer {
  /**
   * Main entry point for the script.
   *
   * @author Michael Beutler
   * @param {Query.Category[]} categories Array of categories.
   * @param {string[]} src Array of source folder ID's.
   * @param {boolean} debug Flag to enable debug mode.
   * @return {void}
   */
  export const run = (
    categories: Query.Category[],
    src: string[],
    debug: boolean = false,
  ): void => {
    // Validate the libraries that are used in the script.
    Helpers.validateLibraries();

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

      // Check if rename is set.
      if (category.rename) {
        // Evaluate new file name.
        const rename =
          typeof category.rename === 'string'
            ? category.rename
            : category.rename({
                getName: () => 'TEMP',
                getId: () => 'TEMP',
                text: 'Lorem Ipsum',
              } as any);

        // Check if rename is valid.
        if (!Helpers.isValidPdfFileName(rename)) {
          throw new Error(
            `Category with name ${category.name} is invalid, every rename property must end with '.pdf' to be able to categorize it!`,
          );
        }
      }

      // Check if priority is set and is valid.
      if (category.priority && typeof category.priority !== 'number') {
        throw new Error(
          `Category with name ${category.name} is invalid, priority must be a number!`,
        );
      }
    }

    // Get the IDs of the source folders and iterate over them.
    const sourceFolders: GoogleAppsScript.Drive.Folder[] = src.map((id) => {
      try {
        return DriveApp.getFolderById(id);
      } catch (error) {
        Logger.log(
          'An error occurred while getting the source folder: ' + error,
        );
        return null;
      }
    });

    if (sourceFolders.includes(null)) {
      throw new Error(
        'One or more source folders are invalid or are not accessible! The script has been terminated.',
      );
    }

    const fileIterators: GoogleAppsScript.Drive.FileIterator[] = [
      ...sourceFolders.map((folder) =>
        folder.getFilesByType('application/pdf'),
      ), // Get all PDF files.
    ];

    // Iterate over all files in all source folders.
    const failures: string[] = [];
    fileIterators.forEach((fileIterator) => {
      while (fileIterator.hasNext()) {
        const file = fileIterator.next();
        const name = file.getName();
        Logger.log('Processing file: ' + name);

        // One failing file must not stop the files after it.
        try {
          processFile(file, categories, debug);
          Logger.log('Finished processing file: ' + name);
        } catch (error) {
          const message = error instanceof Error ? error.message : error;
          Logger.log(`Failed to process ${name}: ${message}`);
          failures.push(`${name}: ${message}`);
        }
      }
    });

    // Fail at the end so that Apps Script still reports the run as failed.
    if (failures.length > 0) {
      throw new Error(
        `${failures.length} file(s) could not be processed. ${failures.join('; ')}`,
      );
    }
  };

  const processFile = (
    file: GoogleAppsScript.Drive.File,
    categories: Query.Category[],
    debug: boolean,
  ): void => {
    const text = Helpers.extractTextFromPDF(file);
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
      return;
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
