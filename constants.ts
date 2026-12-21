
import { JobData, Customer, ShippingLine } from './types';

export const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: (i + 1).toString(),
  label: `Tháng ${i + 1}`
}));

// Generate years from 2023 to 2030
export const YEARS = Array.from({ length: 8 }, (_, i) => 2023 + i);

export const TRANSIT_PORTS = ['HCM', 'HPH'];
export const BANKS = ['TCB Bank', 'MB Bank'];
export const DEFAULT_LINES = ['MSC', 'TSLHN', 'ONE', 'Maersk', 'Cosco', 'Evergreen'];

// NFC Constants
export const BASE_URL_PREFIX = "https://tanhoangarc.github.io/";

export const MOCK_CUSTOMERS: Customer[] = [
  { id: '1', code: 'CUST01', name: 'VinaFoods Co', mst: '0301234567' },
  { id: '2', code: 'CUST02', name: 'TechGlobal', mst: '0309998887' },
  { id: '3', code: 'LH001', name: 'Long Hoàng Logistics', mst: '0305554443' },
];

export const MOCK_SHIPPING_LINES: ShippingLine[] = [
  { id: '1', code: 'MSC', name: 'MSC Vietnam Company Ltd', mst: '0301112223', itemName: 'Phí Local Charge' },
  { id: '2', code: 'ONE', name: 'Ocean Network Express', mst: '0304445556', itemName: 'Phí D/O' },
  { id: '3', code: 'MAERSK', name: 'Maersk Vietnam', mst: '0307778889', itemName: 'Phí Local Charge' },
  { id: '4', code: 'COSCO', name: 'Cosco Shipping Lines', mst: '0302223334', itemName: 'Cước vận chuyển' },
];

export const MOCK_DATA: JobData[] = [
  {
    id: '1',
    month: '10',
    year: 2025,
    jobCode: 'JOB-25-001',
    booking: 'BK123456',
    consol: 'Yes',
    line: 'Maersk',
    customerId: '1',
    customerName: 'VinaFoods Co',
    hbl: '',
    transit: 'HCM',
    
    cost: 15000000,
    sell: 22000000,
    profit: 7000000,
    cont20: 2,
    cont40: 0,

    feeCic: 0,
    feeKimberry: 0,
    feePsc: 0,
    feeEmc: 0,
    feeOther: 0,

    chiPayment: 15000000,
    chiCuoc: 2000000,
    ngayChiCuoc: '2025-10-05',
    ngayChiHoan: '2025-10-25',

    localChargeInvoice: 'INV-001',
    localChargeDate: '2025-10-06',
    localChargeNet: 20000000,
    localChargeVat: 2000000,
    localChargeTotal: 22000000,
    bank: 'TCB Bank',

    maKhCuocId: '1',
    thuCuoc: 2000000,
    ngayThuCuoc: '2025-10-06',
    ngayThuHoan: '2025-10-26',

    extensions: [],
    
    bookingCostDetails: {
      localCharge: { invoice: 'COST-INV-01', date: '2025-10-01', net: 14000000, vat: 1000000, total: 15000000 },
      additionalLocalCharges: [],
      extensionCosts: [],
      deposits: [
        { id: 'd1', amount: 2000000, dateOut: '2025-10-05', dateIn: '2025-10-25' }
      ]
    }
  }
];

export const BRAND_LOGO_SRC =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAKoAAACqCAMAAAAKqCSwAAAACXBIWXMAAAAAAAAAAQCEeRdzAAADAFBMVEUAAAAAAAAAh9MAiNQAjtYAoOkA/wABo+cEkNkGnsYIhKUKh7YMMFYMMV0NRHUOOGYOU4UOXJAOZ5wOc6sPPG0PoM4QQ3YRWJERhb4RqN0TN3ITaKEVebIXgq4ZG38cea0dgLIhfbAhfrAhfrAhfrEkc58lj8orRH4sLYkwMIsxOow7reQ+PpJLXZRVsuFhi69oaqhow+9+o8qDyeuHirifocahyeCo2/TGx9zH5PPZ4u7o5/Dx9fj+/Pz/+/v/' +
  '/v7/'.repeat(192) +
  '/v4y4oPjAAABAHRSTlP///////8A' +
  '/'.repeat(332) +
  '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';

