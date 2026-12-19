import QRCode from "qrcode";

// Official USDT BEP20 contract on BNB Smart Chain (Chain ID 56, 18 decimals)
const USDT_BEP20_CONTRACT = "0x55d398326f99059ff775485246999027b3197955";

export function buildBep20PaymentUri(address: string, exactAmount: number): string {
  const cleanAddress = address.trim();
  // Convert exact USDT amount (supports 3+ micro-decimals like 10.005) to 18-decimal uint256 safely with BigInt
  const microUnits = BigInt(Math.round(exactAmount * 1_000_000));
  const weiAmount = microUnits * 10n ** 12n;
  return `ethereum:${USDT_BEP20_CONTRACT}@56/transfer?address=${cleanAddress}&uint256=${weiAmount.toString()}`;
}

export async function generateBep20InvoiceQr(
  address: string,
  exactAmount: number,
): Promise<{
  paymentUri: string;
  qrDataUrl: string;
  addressQrDataUrl: string;
}> {
  const cleanAddress = address.trim();
  const paymentUri = buildBep20PaymentUri(cleanAddress, exactAmount);

  const qrOpts: QRCode.QRCodeToDataURLOptions = {
    type: "image/png",
    width: 280,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#09090B",
      light: "#FFFFFF",
    },
  };

  const [qrDataUrl, addressQrDataUrl] = await Promise.all([
    QRCode.toDataURL(paymentUri, qrOpts),
    QRCode.toDataURL(cleanAddress, qrOpts),
  ]);

  return { paymentUri, qrDataUrl, addressQrDataUrl };
}
