function randomNumber(length: number) {
  let result = "";

  for (let i = 0; i < length; i++) {
    result += Math.floor(Math.random() * 10);
  }

  return result;
}

export function generateTemporaryPassword() {
  return `AS@${randomNumber(6)}`;
}

export async function generateStaffId() {
  throw new Error("Staff employee IDs are assigned by the employee creation service.");
}
