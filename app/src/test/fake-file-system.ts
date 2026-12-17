// expo-file-system in memory, for tests.
export const files = new Map<string, string>();

export const Paths = { document: { uri: 'file:///documents/' } };

export class File {
  private key: string;
  constructor(dir: { uri: string }, name: string) {
    this.key = dir.uri + name;
  }
  get exists() {
    return files.has(this.key);
  }
  async text() {
    return files.get(this.key) ?? '';
  }
  async write(content: string) {
    files.set(this.key, content);
  }
  delete() {
    files.delete(this.key);
  }
}
