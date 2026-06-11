// Derives a tenant key by index. Path: m/44'/60'/0'/0/{index}.
// Purely functional: (mnemonic, index) → {address, publicKey, privateKey}.
import { Mnemonic, HDNodeWallet } from 'ethers';

const BASE_PATH = "m/44'/60'/0'/0";

/**
 * @param {string} mnemonicPhrase a valid BIP39 phrase
 * @param {number} index >= 0
 * @returns {{address: string, publicKey: string, privateKey: string}}
 */
export function derive(mnemonicPhrase, index) {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error('index must be a non-negative integer');
  }
  const mnemonic = Mnemonic.fromPhrase(mnemonicPhrase);
  const node = HDNodeWallet.fromMnemonic(mnemonic, `${BASE_PATH}/${index}`);
  return {
    address: node.address,
    publicKey: node.publicKey,
    privateKey: node.privateKey,
  };
}
