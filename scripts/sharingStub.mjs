export const isAvailableAsync = async () => false;

export const shareAsync = async () => {
  throw new Error("Mock expo-sharing when testing file exports");
};
