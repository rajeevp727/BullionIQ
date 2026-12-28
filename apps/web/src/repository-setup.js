import { createRepositoryRecoveryKey } from './repository-crypto.js';

// Only a freshly generated key can initialize a file. Existing keys are
// accepted for reads, including keys issued by earlier versions.
export function repositorySetup() {
  let generated = '';
  return {
    generate() {
      generated = createRepositoryRecoveryKey();
      return generated;
    },
    clear() { generated = ''; },
    take({ create, required, entered }) {
      const value = entered.trim();
      if (create && required) throw new Error('Reconnect with your original recovery key.');
      if (create && !generated) throw new Error('Generate a recovery key first.');
      if (create && value !== generated) {
        throw new Error('The keys do not match. Check the copy you saved.');
      }
      if (!value) throw new Error('Enter your recovery key.');
      generated = '';
      return value;
    }
  };
}
