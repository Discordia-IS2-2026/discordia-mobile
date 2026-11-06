export const Paths = { cache: "file:///test-cache" };

export class File {
  constructor() {
    throw new Error("Mock expo-file-system when testing file exports");
  }
}
