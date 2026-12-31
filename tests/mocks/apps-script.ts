/**
 * Small in-memory replacement for the Google Apps Script services.
 */
export interface FakeFile {
  name: string;
  text: string;
  /** Makes text extraction fail with this message. */
  error?: string;
  created?: Date;
  updated?: Date;
}

export interface FakeDrive {
  /** Actions that changed the user's files, in order. */
  actions: string[];
  /** Messages written with Logger.log. */
  logs: string[];
  /** Temporary documents that were not deleted. */
  temporaryDocuments: Set<string>;
  /** Files that text was extracted from. */
  scanned: string[];
  /** Language used for each extraction. */
  languages: string[];
}

export const SOURCE_ID = 'source';

const iterator = <T>(items: T[]) => {
  let index = 0;
  return {hasNext: () => index < items.length, next: () => items[index++]};
};

export const createStore = (values: {[key: string]: string} = {}) => ({
  values,
  getProperties: () => ({...values}),
  setProperty: (key: string, value: string) => {
    values[key] = value;
  },
  deleteProperty: (key: string) => {
    delete values[key];
  },
});

export const installAppsScript = (files: FakeFile[] = []): FakeDrive => {
  const state: FakeDrive = {
    actions: [],
    logs: [],
    temporaryDocuments: new Set(),
    scanned: [],
    languages: [],
  };
  const texts: {[id: string]: string} = {};
  const folders: {[path: string]: any} = {};
  let nextId = 1;

  const getFolder = (path: string): any => {
    if (!folders[path]) {
      const children: {[name: string]: any} = {};
      folders[path] = {
        getId: () => path,
        getFoldersByName: (name: string) =>
          iterator(children[name] ? [children[name]] : []),
        createFolder: (name: string) => {
          state.actions.push(`create folder ${path}${name}/`);
          children[name] = getFolder(`${path}${name}/`);
          return children[name];
        },
      };
    }
    return folders[path];
  };

  const createFile = (file: FakeFile, index: number) => {
    let name = file.name;
    return {
      getId: () => `file-${index}`,
      getName: () => name,
      getDateCreated: () => file.created || new Date(2020, 0, 5),
      getLastUpdated: () => file.updated || new Date(2020, 0, 6),
      setName: (value: string) => {
        if (value !== name) state.actions.push(`rename ${name} to ${value}`);
        name = value;
      },
      moveTo: (folder: any) =>
        state.actions.push(`move ${name} to ${folder.getId()}`),
      getBlob: () => ({
        getName: () => name,
        getContentType: () => 'application/pdf',
        text: file.text,
        error: file.error,
      }),
    };
  };

  Object.assign(globalThis, {
    Logger: {log: (message: string) => state.logs.push(message)},
    DriveApp: {
      getRootFolder: () => getFolder('/'),
      getFolderById: (id: string) => {
        if (id !== SOURCE_ID) throw new Error('Folder not found');
        return {
          getId: () => id,
          getFilesByType: () => iterator(files.map(createFile)),
        };
      },
    },
    Drive: {
      Files: {
        insert: (resource: any, blob?: any, params?: any) => {
          const id = `new-${nextId++}`;
          if (blob) {
            if (blob.error) throw new Error(blob.error);
            state.scanned.push(resource.title);
            state.languages.push(params.ocrLanguage);
            state.temporaryDocuments.add(id);
            texts[id] = blob.text;
          } else {
            state.actions.push(
              `shortcut ${resource.title} in ${resource.parents[0].id}`,
            );
          }
          return {id};
        },
        remove: (id: string) => state.temporaryDocuments.delete(id),
      },
    },
    Utilities: {
      DigestAlgorithm: {},
      Charset: {},
      computeDigest: (_algorithm: any, value: string) => value,
      base64Encode: (value: string) => value,
    },
    DocumentApp: {
      openById: (id: string) => ({
        getId: () => id,
        getBody: () => ({getText: () => texts[id]}),
      }),
    },
  });

  return state;
};
