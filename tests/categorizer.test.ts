import {ScanCategorizer} from '../src/categorizer';
import {Helpers} from '../src/helpers';
import {Query} from '../src/query';
import {FakeFile, installAppsScript, SOURCE_ID} from './mocks/apps-script';

const invoices: Query.Category = {
  name: 'Invoices',
  conditions: [Query.or('invoice')],
  path: 'Invoices/$y',
};

const run = (files: FakeFile[], categories: Query.Category[]) => {
  const drive = installAppsScript(files);
  ScanCategorizer.run(categories, [SOURCE_ID]);
  return drive;
};

describe('ScanCategorizer.run()', () => {
  describe('files', () => {
    it('should move a matching file and create missing folders', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'an invoice here'}],
        [invoices],
      );
      expect(drive.actions).toEqual([
        'create folder /Invoices/',
        'create folder /Invoices/2022/',
        'move 2022-03-15.pdf to /Invoices/2022/',
      ]);
    });

    it('should reuse existing folders', () => {
      const drive = run(
        [
          {name: '2022-03-15.pdf', text: 'invoice'},
          {name: '2022-03-16.pdf', text: 'invoice'},
        ],
        [invoices],
      );
      expect(
        drive.actions.filter((a) => a.startsWith('create folder')),
      ).toHaveLength(2);
      expect(drive.actions).toContain('move 2022-03-16.pdf to /Invoices/2022/');
    });

    it('should ignore empty parts in a path', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'invoice'}],
        [{...invoices, path: '/Invoices//$y/'}],
      );
      expect(drive.actions).toContain('move 2022-03-15.pdf to /Invoices/2022/');
    });

    it('should use the creation date when the name has several dates', () => {
      const drive = run(
        [{name: '2022-03-15 to 2023-04-16.pdf', text: 'invoice'}],
        [invoices],
      );
      expect(drive.actions).toContain('create folder /Invoices/2020/');
    });

    it('should leave files that match no category untouched', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'a letter'}],
        [invoices],
      );
      expect(drive.actions).toEqual([]);
      expect(drive.logs).toContain(
        "The file 2022-03-15.pdf doesn't match any configured category.",
      );
    });

    it('should delete the temporary document', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'invoice'}],
        [invoices],
      );
      expect(drive.scanned).toEqual(['2022-03-15.pdf']);
      expect(drive.temporaryDocuments.size).toBe(0);
    });

    ['scan.pdf', '2022-19-39.pdf', '2022-02-30.pdf'].forEach((name) => {
      it(`should use the creation date for ${name}`, () => {
        const drive = run(
          [
            {name, text: 'invoice', created: new Date(2021, 5, 1)},
            {name: '2022-03-15.pdf', text: 'invoice'},
          ],
          [invoices],
        );
        expect(drive.actions).toContain(`move ${name} to /Invoices/2021/`);
        expect(drive.actions).toContain(
          'move 2022-03-15.pdf to /Invoices/2022/',
        );
      });
    });

    ['2022-03-15.PDF', '2022-03-15.Pdf'].forEach((name) => {
      it(`should accept the extension of ${name}`, () => {
        const drive = run([{name, text: 'invoice'}], [invoices]);
        expect(drive.actions).toContain(`move ${name} to /Invoices/2022/`);
      });
    });

    it('should reject file names without a PDF extension', () => {
      expect(() =>
        run([{name: '2022-03-15.txt', text: 'invoice'}], [invoices]),
      ).toThrow("must end with '.pdf'");
    });

    it('should continue after a failing file and report it at the end', () => {
      const drive = installAppsScript([
        {name: 'broken.pdf', text: '', error: 'Conversion failed'},
        {name: '2022-03-15.pdf', text: 'invoice'},
      ]);
      expect(() => ScanCategorizer.run([invoices], [SOURCE_ID])).toThrow(
        '1 file(s) could not be processed. broken.pdf: Conversion failed',
      );
      expect(drive.logs).toContain(
        'Failed to process broken.pdf: Conversion failed',
      );
      expect(drive.actions).toContain('move 2022-03-15.pdf to /Invoices/2022/');
    });

    it('should log the extracted text only in debug mode', () => {
      const files = [{name: '2022-03-15.pdf', text: 'invoice'}];
      expect(run(files, [invoices]).logs).not.toContain(
        'Extracted text: invoice',
      );

      const drive = installAppsScript(files);
      ScanCategorizer.run([invoices], [SOURCE_ID], {}, true);
      expect(drive.logs).toContain('Extracted text: invoice');
    });
  });

  describe('rename', () => {
    it('should rename with a string', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'invoice'}],
        [{...invoices, rename: 'Invoice $y-$m-$d.pdf'}],
      );
      expect(drive.actions).toContain(
        'rename 2022-03-15.pdf to Invoice 2022-03-15.pdf',
      );
    });

    it('should rename with a function that receives the text', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'invoice'}],
        [{...invoices, rename: (file) => `My ${file.text}.pdf`}],
      );
      expect(drive.actions).toContain(
        'rename 2022-03-15.pdf to My invoice.pdf',
      );
    });

    it('should allow every file method in a rename function', () => {
      const drive = run(
        [{name: '2022-03-15.pdf', text: 'invoice'}],
        [
          {
            ...invoices,
            rename: (file) =>
              `${file.getDateCreated().getFullYear()} ${file.getName()}`,
          },
        ],
      );
      expect(drive.actions).toContain(
        'rename 2022-03-15.pdf to 2020 2022-03-15.pdf',
      );
    });

    it('should call a rename function only for matching files', () => {
      const rename = jest.fn(() => 'Invoice.pdf');
      run([{name: 'letter.pdf', text: 'a letter'}], [{...invoices, rename}]);
      expect(rename).not.toHaveBeenCalled();
    });

    it('should not move a file when a rename function returns no PDF name', () => {
      const drive = installAppsScript([
        {name: '2022-03-15.pdf', text: 'invoice'},
      ]);
      expect(() =>
        ScanCategorizer.run(
          [{...invoices, rename: () => 'Invoice'}],
          [SOURCE_ID],
        ),
      ).toThrow("2022-03-15.pdf: The file name must end with '.pdf'");
      expect(drive.actions).toEqual([]);
    });
  });

  describe('several categories', () => {
    const taxes: Query.Category = {
      name: 'Taxes',
      conditions: [Query.or('invoice')],
      path: 'Taxes/$y',
    };
    const files = [{name: '2022-03-15.pdf', text: 'invoice'}];

    it('should move the file to the category with the highest priority', () => {
      const drive = run(files, [invoices, {...taxes, priority: 1}]);
      expect(drive.actions).toContain('move 2022-03-15.pdf to /Taxes/2022/');
      expect(drive.actions.join()).not.toContain('Invoices');
    });

    it('should create a shortcut for secondary categories', () => {
      const drive = run(files, [invoices, {...taxes, allowSecondary: true}]);
      expect(drive.actions).toContain('move 2022-03-15.pdf to /Invoices/2022/');
      expect(drive.actions).toContain(
        'shortcut 2022-03-15.pdf in /Taxes/2022/',
      );
    });

    it('should use the original name and date for every category', () => {
      const drive = run(files, [
        {...invoices, rename: 'Bill.pdf'},
        {...taxes, allowSecondary: true},
      ]);
      expect(drive.actions).toContain('move Bill.pdf to /Invoices/2022/');
      expect(drive.actions).toContain(
        'shortcut 2022-03-15.pdf in /Taxes/2022/',
      );
    });

    it('should create the configured shortcuts', () => {
      const drive = run(files, [{...invoices, shortcuts: ['Archive/$y/$m']}]);
      expect(drive.actions).toContain(
        'shortcut 2022-03-15.pdf in /Archive/2022/03/',
      );
    });
  });

  describe('configuration', () => {
    const invalid: [string, Partial<Query.Category>, string][] = [
      ['no conditions', {conditions: []}, 'at least one condition'],
      ['a short path', {path: 'abc'}, 'path length'],
      ['a rename value without .pdf', {rename: 'Invoice'}, "end with '.pdf'"],
      ['an empty rename value', {rename: ''}, "end with '.pdf'"],
      ['a text priority', {priority: '1' as any}, 'priority must be a number'],
    ];

    invalid.forEach(([label, change, message]) => {
      it(`should reject ${label} before touching any file`, () => {
        const drive = installAppsScript([
          {name: '2022-03-15.pdf', text: 'invoice'},
        ]);
        expect(() =>
          ScanCategorizer.run([{...invoices, ...change}], [SOURCE_ID]),
        ).toThrow(message);
        expect(drive.actions).toEqual([]);
        expect(drive.scanned).toEqual([]);
      });
    });

    ['', ' ', 1, null].forEach((language) => {
      it(`should reject ${JSON.stringify(language)} as language`, () => {
        installAppsScript();
        expect(() =>
          ScanCategorizer.run([invoices], [SOURCE_ID], {
            language: language as any,
          }),
        ).toThrow('must be a language code');
      });
    });

    it('should reject source folders that cannot be opened', () => {
      installAppsScript();
      expect(() => ScanCategorizer.run([invoices], ['unknown'])).toThrow(
        'source folders are invalid',
      );
    });
  });
});

describe('Helpers.validateLibraries()', () => {
  ['DriveApp', 'DocumentApp'].forEach((service) => {
    it(`should throw when ${service} is missing`, () => {
      installAppsScript();
      (globalThis as any)[service] = undefined;
      expect(() => Helpers.validateLibraries()).toThrow(
        `${service} library missing.`,
      );
    });
  });

  it('should throw when the Drive service is missing', () => {
    installAppsScript();
    (globalThis as any).Drive = {};
    expect(() => Helpers.validateLibraries()).toThrow('Drive library missing.');
  });
});

describe('Helpers.extractTextFromPDF()', () => {
  const failToOpen = () => {
    const drive = installAppsScript([
      {name: '2022-03-15.pdf', text: 'invoice'},
    ]);
    (globalThis as any).DocumentApp.openById = () => {
      throw new Error('Document unavailable');
    };
    return drive;
  };

  it('should delete the temporary document when reading fails', () => {
    const drive = failToOpen();
    expect(() => ScanCategorizer.run([invoices], [SOURCE_ID])).toThrow(
      'Document unavailable',
    );
    expect(drive.scanned).toEqual(['2022-03-15.pdf']);
    expect(drive.temporaryDocuments.size).toBe(0);
  });

  it('should report the original error when deleting fails too', () => {
    const drive = failToOpen();
    (globalThis as any).Drive.Files.remove = () => {
      throw new Error('Delete failed');
    };
    expect(() => ScanCategorizer.run([invoices], [SOURCE_ID])).toThrow(
      'Document unavailable',
    );
    expect(drive.logs.join()).toContain(
      'Could not delete the temporary document new-1: Error: Delete failed',
    );
  });
});
