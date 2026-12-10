import SettingsPage from "../pageObjects/SettingsPage";

export async function executeSOpenSettings(): Promise<{ title: string; message: string }> {
  await SettingsPage.open();
  return { title: await SettingsPage.getTitle(), message: "Opened Settings" };
}

export async function executeSOpenMissingScreen(): Promise<{ message: string }> {
  await SettingsPage.open();
  await SettingsPage.clickMissing();
  return { message: "Opened the screen" };
}

export async function executeSTypePin(pin: string): Promise<{ message: string }> {
  await SettingsPage.openPinEntry();
  try {
    await SettingsPage.typeInPinField(pin);
  } finally {
    await SettingsPage.close();
  }
  return { message: "Typed the PIN, confirmed nothing" };
}
