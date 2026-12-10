import XPage from "../pageObjects/XPage";

export async function executeXOpenApp(): Promise<{ heading: string; message: string }> {
  await XPage.open();
  await XPage.clickLaunch();
  return { heading: await XPage.getHeading(), message: "Launched" };
}

export async function executeXReadHome(): Promise<{ heading: string; message: string }> {
  await XPage.open();
  return { heading: await XPage.getHeading(), message: "Read the heading" };
}

export async function executeXSignIn(input: { email: string; password: string }) {
  await XPage.open();
  await XPage.signIn(input.email, input.password);
  return { heading: await XPage.getHeading(), message: "Signed in" };
}
