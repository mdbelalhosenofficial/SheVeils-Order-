export interface BdDistrictEntry {
  id: string;
  en: string;
  bn: string;
  division: string;
  aliases: string[];
}

export interface BdAreaEntry {
  en: string;
  bn: string;
  districtId: string;
  zone: 'inside' | 'outside';
  aliases?: string[];
}

/**
 * Normalize text for bilingual (Bangla + English) fuzzy location comparison:
 * - NFC Unicode normalization
 * - Converts Bangla digits to English digits
 * - Unifies visually equivalent Bangla forms (ো -> ে+া, ৌ -> ে+ৗ, র+় -> ড় etc.)
 * - Unifies ী/ি, ূ/ু mildly ONLY in phonetic helper when needed, while keeping exact lowercase clean
 */
export function normalizeLocationText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/য়/g, 'য়')
    .replace(/ড়/g, 'ড়')
    .replace(/ঢ়/g, 'ঢ়')
    .replace(/['’`]/g, '')
    .toLowerCase()
    .trim();
}

export const BD_DIVISIONS: Array<{ id: string; en: string; bn: string; aliases: string[] }> = [
  { id: 'dhaka', en: 'Dhaka', bn: 'ঢাকা', aliases: ['dhaka division', 'ঢাকা বিভাগ'] },
  { id: 'chattogram', en: 'Chattogram', bn: 'চট্টগ্রাম', aliases: ['chittagong division', 'চট্টগ্রাম বিভাগ'] },
  { id: 'rajshahi', en: 'Rajshahi', bn: 'রাজশাহী', aliases: ['rajshahi division', 'রাজশাহী বিভাগ'] },
  { id: 'khulna', en: 'Khulna', bn: 'খুলনা', aliases: ['khulna division', 'খুলনা বিভাগ'] },
  { id: 'barishal', en: 'Barishal', bn: 'বরিশাল', aliases: ['barisal division', 'বরিশাল বিভাগ'] },
  { id: 'sylhet', en: 'Sylhet', bn: 'সিলেট', aliases: ['sylhet division', 'সিলেট বিভাগ'] },
  { id: 'rangpur', en: 'Rangpur', bn: 'রংপুর', aliases: ['rangpur division', 'রংপুর বিভাগ'] },
  { id: 'mymensingh', en: 'Mymensingh', bn: 'ময়মনসিংহ', aliases: ['mymensingh division', 'ময়মনসিংহ বিভাগ', 'ময়মনসিংহ বিভাগ'] },
];

/**
 * All 64 Districts of Bangladesh with Bangla & English spellings/aliases
 */
export const BD_DISTRICTS: BdDistrictEntry[] = [
  // Dhaka Division (13)
  { id: 'dhaka', en: 'Dhaka', bn: 'ঢাকা', division: 'dhaka', aliases: ['dhaka', 'daka', 'dhk', 'ঢাকা'] },
  { id: 'faridpur', en: 'Faridpur', bn: 'ফরিদপুর', division: 'dhaka', aliases: ['faridpur', 'foridpur', 'ফরিদপুর'] },
  { id: 'gazipur', en: 'Gazipur', bn: 'গাজীপুর', division: 'dhaka', aliases: ['gazipur', 'gajipur', 'গাজীপুর', 'গাজিপুর'] },
  { id: 'gopalganj', en: 'Gopalganj', bn: 'গোপালগঞ্জ', division: 'dhaka', aliases: ['gopalganj', 'gopalgonj', 'গোপালগঞ্জ', 'গোপালগন্জ'] },
  { id: 'kishoreganj', en: 'Kishoreganj', bn: 'কিশোরগঞ্জ', division: 'dhaka', aliases: ['kishoreganj', 'kishorganj', 'kishoregonj', 'কিশোরগঞ্জ', 'কিশোরগন্জ'] },
  { id: 'madaripur', en: 'Madaripur', bn: 'মাদারীপুর', division: 'dhaka', aliases: ['madaripur', 'মাদারীপুর', 'মাদারিপুর'] },
  { id: 'manikganj', en: 'Manikganj', bn: 'মানিকগঞ্জ', division: 'dhaka', aliases: ['manikganj', 'manikgonj', 'মানিকগঞ্জ', 'মানিকগন্জ'] },
  { id: 'munshiganj', en: 'Munshiganj', bn: 'মুন্সীগঞ্জ', division: 'dhaka', aliases: ['munshiganj', 'munshigonj', 'bikrampur', 'মুন্সীগঞ্জ', 'মুন্সিগঞ্জ', 'বিক্রমপুর'] },
  { id: 'narayanganj', en: 'Narayanganj', bn: 'নারায়ণগঞ্জ', division: 'dhaka', aliases: ['narayanganj', 'narayangonj', 'narayongonj', 'n.ganj', 'nganj', 'নারায়ণগঞ্জ', 'নারায়ণগঞ্জ', 'নারায়নগঞ্জ'] },
  { id: 'narsingdi', en: 'Narsingdi', bn: 'নরসিংদী', division: 'dhaka', aliases: ['narsingdi', 'narshingdi', 'norshingdi', 'নরসিংদী', 'নরসিংদি'] },
  { id: 'rajbari', en: 'Rajbari', bn: 'রাজবাড়ী', division: 'dhaka', aliases: ['rajbari', 'রাজবাড়ী', 'রাজবাড়ী', 'রাজবাড়ি'] },
  { id: 'shariatpur', en: 'Shariatpur', bn: 'শরীয়তপুর', division: 'dhaka', aliases: ['shariatpur', 'shoriotpur', 'শরীয়তপুর', 'শরীয়তপুর', 'শরিয়তপুর'] },
  { id: 'tangail', en: 'Tangail', bn: 'টাঙ্গাইল', division: 'dhaka', aliases: ['tangail', 'tangayel', 'টাঙ্গাইল', 'টাংগাইল'] },

  // Chattogram Division (11)
  { id: 'chattogram', en: 'Chattogram', bn: 'চট্টগ্রাম', division: 'chattogram', aliases: ['chattogram', 'chittagong', 'ctg', 'chattagram', 'চট্টগ্রাম', 'চট্রগ্রাম', 'চিটাগাং'] },
  { id: 'bandarban', en: 'Bandarban', bn: 'বান্দরবান', division: 'chattogram', aliases: ['bandarban', 'bandorban', 'বান্দরবান'] },
  { id: 'brahmanbaria', en: 'Brahmanbaria', bn: 'ব্রাহ্মণবাড়িয়া', division: 'chattogram', aliases: ['brahmanbaria', 'brahman baria', 'b.baria', 'bbaria', 'ব্রাহ্মণবাড়িয়া', 'ব্রাহ্মণবাড়িয়া', 'বি বাড়িয়া'] },
  { id: 'chandpur', en: 'Chandpur', bn: 'চাঁদপুর', division: 'chattogram', aliases: ['chandpur', 'chadpur', 'চাঁদপুর', 'চাদপুর'] },
  { id: 'coxsbazar', en: "Cox's Bazar", bn: 'কক্সবাজার', division: 'chattogram', aliases: ['coxs bazar', 'coxsbazar', 'cox bazar', 'কক্সবাজার', 'কক্স বাজার'] },
  { id: 'cumilla', en: 'Cumilla', bn: 'কুমিল্লা', division: 'chattogram', aliases: ['cumilla', 'comilla', 'কুমিল্লা'] },
  { id: 'feni', en: 'Feni', bn: 'ফেনী', division: 'chattogram', aliases: ['feni', 'pheni', 'ফেনী', 'ফেনি'] },
  { id: 'khagrachhari', en: 'Khagrachhari', bn: 'খাগড়াছড়ি', division: 'chattogram', aliases: ['khagrachhari', 'khagrachari', 'খাগড়াছড়ি', 'খাগড়াছড়ি', 'খাগড়াছরি'] },
  { id: 'lakshmipur', en: 'Lakshmipur', bn: 'লক্ষ্মীপুর', division: 'chattogram', aliases: ['lakshmipur', 'laxmipur', 'lokkhipur', 'লক্ষ্মীপুর', 'লক্ষীপুর', 'লক্ষিপুর'] },
  { id: 'noakhali', en: 'Noakhali', bn: 'নোয়াখালী', division: 'chattogram', aliases: ['noakhali', 'nowakhali', 'নোয়াখালী', 'নোয়াখালী', 'নোয়াখালি'] },
  { id: 'rangamati', en: 'Rangamati', bn: 'রাঙ্গামাটি', division: 'chattogram', aliases: ['rangamati', 'রাঙ্গামাটি', 'রাঙামাটি'] },

  // Rajshahi Division (8)
  { id: 'rajshahi', en: 'Rajshahi', bn: 'রাজশাহী', division: 'rajshahi', aliases: ['rajshahi', 'rajshai', 'রাজশাহী', 'রাজশাহি'] },
  { id: 'bogura', en: 'Bogura', bn: 'বগুড়া', division: 'rajshahi', aliases: ['bogura', 'bogra', 'বগুড়া', 'বগুড়া', 'বগুরা'] },
  { id: 'chapainawabganj', en: 'Chapainawabganj', bn: 'চাঁপাইনবাবগঞ্জ', division: 'rajshahi', aliases: ['chapainawabganj', 'chapai nawabganj', 'chapai', 'nawabganj', 'চাঁপাইনবাবগঞ্জ', 'চাপাইনবাবগঞ্জ'] },
  { id: 'joypurhat', en: 'Joypurhat', bn: 'জয়পুরহাট', division: 'rajshahi', aliases: ['joypurhat', 'jaipurhat', 'জয়পুরহাট', 'জয়পুরহাট'] },
  { id: 'naogaon', en: 'Naogaon', bn: 'নওগাঁ', division: 'rajshahi', aliases: ['naogaon', 'nougaon', 'নওগাঁ', 'নওগা'] },
  { id: 'natore', en: 'Natore', bn: 'নাটোর', division: 'rajshahi', aliases: ['natore', 'nator', 'নাটোর'] },
  { id: 'pabna', en: 'Pabna', bn: 'পাবনা', division: 'rajshahi', aliases: ['pabna', 'পাবনা'] },
  { id: 'sirajganj', en: 'Sirajganj', bn: 'সিরাজগঞ্জ', division: 'rajshahi', aliases: ['sirajganj', 'sirajgonj', 'সিরাজগঞ্জ', 'সিরাজগন্জ'] },

  // Khulna Division (10)
  { id: 'khulna', en: 'Khulna', bn: 'খুলনা', division: 'khulna', aliases: ['khulna', 'খুলনা'] },
  { id: 'bagerhat', en: 'Bagerhat', bn: 'বাগেরহাট', division: 'khulna', aliases: ['bagerhat', 'বাগেরহাট'] },
  { id: 'chuadanga', en: 'Chuadanga', bn: 'চুয়াডাঙ্গা', division: 'khulna', aliases: ['chuadanga', 'চুয়াডাঙ্গা', 'চুয়াডাঙ্গা'] },
  { id: 'jashore', en: 'Jashore', bn: 'যশোর', division: 'khulna', aliases: ['jashore', 'jessore', 'jossore', 'যশোর'] },
  { id: 'jhenaidah', en: 'Jhenaidah', bn: 'ঝিনাইদহ', division: 'khulna', aliases: ['jhenaidah', 'jhinaidah', 'jhenidah', 'ঝিনাইদহ', 'ঝিনাইদাহ'] },
  { id: 'kushtia', en: 'Kushtia', bn: 'কুষ্টিয়া', division: 'khulna', aliases: ['kushtia', 'kustia', 'কুষ্টিয়া', 'কুষ্টিয়া'] },
  { id: 'magura', en: 'Magura', bn: 'মাগুরা', division: 'khulna', aliases: ['magura', 'মাগুরা'] },
  { id: 'meherpur', en: 'Meherpur', bn: 'মেহেরপুর', division: 'khulna', aliases: ['meherpur', 'মেহেরপুর'] },
  { id: 'narail', en: 'Narail', bn: 'নড়াইল', division: 'khulna', aliases: ['narail', 'norail', 'নড়াইল', 'নড়াইল'] },
  { id: 'satkhira', en: 'Satkhira', bn: 'সাতক্ষীরা', division: 'khulna', aliases: ['satkhira', 'সাতক্ষীরা', 'সাতক্ষিরা'] },

  // Barishal Division (6)
  { id: 'barishal', en: 'Barishal', bn: 'বরিশাল', division: 'barishal', aliases: ['barishal', 'barisal', 'বরিশাল'] },
  { id: 'barguna', en: 'Barguna', bn: 'বরগুনা', division: 'barishal', aliases: ['barguna', 'borguna', 'বরগুনা'] },
  { id: 'bhola', en: 'Bhola', bn: 'ভোলা', division: 'barishal', aliases: ['bhola', 'vola', 'ভোলা'] },
  { id: 'jhalokathi', en: 'Jhalokathi', bn: 'ঝালকাঠি', division: 'barishal', aliases: ['jhalokathi', 'jhalakathi', 'jhalokati', 'ঝালকাঠি', 'ঝালকাটি'] },
  { id: 'patuakhali', en: 'Patuakhali', bn: 'পটুয়াখালী', division: 'barishal', aliases: ['patuakhali', 'পটুয়াখালী', 'পটুয়াখালী', 'পটুয়াখালি'] },
  { id: 'pirojpur', en: 'Pirojpur', bn: 'পিরোজপুর', division: 'barishal', aliases: ['pirojpur', 'perojpur', 'পিরোজপুর'] },

  // Sylhet Division (4)
  { id: 'sylhet', en: 'Sylhet', bn: 'সিলেট', division: 'sylhet', aliases: ['sylhet', 'silet', 'sylht', 'সিলেট'] },
  { id: 'habiganj', en: 'Habiganj', bn: 'হবিগঞ্জ', division: 'sylhet', aliases: ['habiganj', 'hobiganj', 'hobigonj', 'হবিগঞ্জ', 'হবিগন্জ'] },
  { id: 'moulvibazar', en: 'Moulvibazar', bn: 'মৌলভীবাজার', division: 'sylhet', aliases: ['moulvibazar', 'maulvibazar', 'moulovibazar', 'মৌলভীবাজার', 'মৌলভিবাজার'] },
  { id: 'sunamganj', en: 'Sunamganj', bn: 'সুনামগঞ্জ', division: 'sylhet', aliases: ['sunamganj', 'sunamgonj', 'সুনামগঞ্জ', 'সুনামগন্জ'] },

  // Rangpur Division (8)
  { id: 'rangpur', en: 'Rangpur', bn: 'রংপুর', division: 'rangpur', aliases: ['rangpur', 'rongpur', 'রংপুর'] },
  { id: 'dinajpur', en: 'Dinajpur', bn: 'দিনাজপুর', division: 'rangpur', aliases: ['dinajpur', 'দিনাজপুর'] },
  { id: 'gaibandha', en: 'Gaibandha', bn: 'গাইবান্ধা', division: 'rangpur', aliases: ['gaibandha', 'গাইবান্ধা'] },
  { id: 'kurigram', en: 'Kurigram', bn: 'কুড়িগ্রাম', division: 'rangpur', aliases: ['kurigram', 'কুড়িগ্রাম', 'কুড়িগ্রাম'] },
  { id: 'lalmonirhat', en: 'Lalmonirhat', bn: 'লালমনিরহাট', division: 'rangpur', aliases: ['lalmonirhat', 'লালমনিরহাট'] },
  { id: 'nilphamari', en: 'Nilphamari', bn: 'নীলফামারী', division: 'rangpur', aliases: ['nilphamari', 'নীলফামারী', 'নিলফামারি'] },
  { id: 'panchagarh', en: 'Panchagarh', bn: 'পঞ্চগড়', division: 'rangpur', aliases: ['panchagarh', 'panchagar', 'পঞ্চগড়', 'পঞ্চগড়'] },
  { id: 'thakurgaon', en: 'Thakurgaon', bn: 'ঠাকুরগাঁও', division: 'rangpur', aliases: ['thakurgaon', 'ঠাকুরগাঁও', 'ঠাকুরগাও'] },

  // Mymensingh Division (4)
  { id: 'mymensingh', en: 'Mymensingh', bn: 'ময়মনসিংহ', division: 'mymensingh', aliases: ['mymensingh', 'mymensing', 'ময়মনসিংহ', 'ময়মনসিংহ'] },
  { id: 'jamalpur', en: 'Jamalpur', bn: 'জামালপুর', division: 'mymensingh', aliases: ['jamalpur', 'জামালপুর'] },
  { id: 'netrokona', en: 'Netrokona', bn: 'নেত্রকোনা', division: 'mymensingh', aliases: ['netrokona', 'netrakona', 'নেত্রকোনা', 'নেত্রকোণা'] },
  { id: 'sherpur', en: 'Sherpur', bn: 'শেরপুর', division: 'mymensingh', aliases: ['sherpur', 'শেরপুর'] },
];

/**
 * Dhaka City Corporation Areas / Thanas (Inside Dhaka Delivery Zone)
 * + Major Thanas / Upazilas across all districts (Outside Dhaka Delivery Zone)
 */
export const BD_AREAS: BdAreaEntry[] = [
  // ---- Dhaka City Metro Thanas & Major Neighborhoods (inside) ----
  { en: 'Mirpur', bn: 'মিরপুর', districtId: 'dhaka', zone: 'inside', aliases: ['mirpur', 'mirpr', 'মিরপুর', 'মিরপর'] },
  { en: 'Pallabi', bn: 'পল্লবী', districtId: 'dhaka', zone: 'inside', aliases: ['pallabi', 'polobi', 'পল্লবী', 'পল্লবি'] },
  { en: 'Kafrul', bn: 'কাফরুল', districtId: 'dhaka', zone: 'inside', aliases: ['kafrul', 'কাফরুল'] },
  { en: 'Kazipara', bn: 'কাজীপাড়া', districtId: 'dhaka', zone: 'inside', aliases: ['kazipara', 'kajipara', 'কাজীপাড়া', 'কাজিপাড়া'] },
  { en: 'Shewrapara', bn: 'শেওড়াপাড়া', districtId: 'dhaka', zone: 'inside', aliases: ['shewrapara', 'sewrapara', 'শেওড়াপাড়া', 'শেওড়াপাড়া'] },
  { en: 'Rupnagar', bn: 'রূপনগর', districtId: 'dhaka', zone: 'inside', aliases: ['rupnagar', 'রূপনগর', 'রুপনগর'] },
  { en: 'Darus Salam', bn: 'দারুস সালাম', districtId: 'dhaka', zone: 'inside', aliases: ['darus salam', 'দারুস সালাম'] },
  { en: 'Shah Ali', bn: 'শাহ আলী', districtId: 'dhaka', zone: 'inside', aliases: ['shah ali', 'শাহ আলী'] },
  { en: 'Gabtoli', bn: 'গাবতলী', districtId: 'dhaka', zone: 'inside', aliases: ['gabtoli', 'গাবতলী', 'গাবতলি'] },
  { en: 'Kallyanpur', bn: 'কল্যাণপুর', districtId: 'dhaka', zone: 'inside', aliases: ['kallyanpur', 'kalayanpur', 'kalyanpur', 'কল্যাণপুর'] },
  { en: 'Dhanmondi', bn: 'ধানমন্ডি', districtId: 'dhaka', zone: 'inside', aliases: ['dhanmondi', 'dhanmandi', 'dhanmndi', 'ধানমন্ডি', 'ধানমন্ডী'] },
  { en: 'Kalabagan', bn: 'কলাবাগান', districtId: 'dhaka', zone: 'inside', aliases: ['kalabagan', 'কলাবাগান'] },
  { en: 'Green Road', bn: 'গ্রীন রোড', districtId: 'dhaka', zone: 'inside', aliases: ['green road', 'গ্রীন রোড', 'গ্রিন রোড'] },
  { en: 'Panthapath', bn: 'পান্থপথ', districtId: 'dhaka', zone: 'inside', aliases: ['panthapath', 'পান্থপথ'] },
  { en: 'Elephant Road', bn: 'এলিফ্যান্ট রোড', districtId: 'dhaka', zone: 'inside', aliases: ['elephant road', 'এলিফ্যান্ট রোড'] },
  { en: 'New Market', bn: 'নিউ মার্কেট', districtId: 'dhaka', zone: 'inside', aliases: ['new market', 'নিউ মার্কেট'] },
  { en: 'Azimpur', bn: 'আজিমপুর', districtId: 'dhaka', zone: 'inside', aliases: ['azimpur', 'আজিমপুর'] },
  { en: 'Lalbagh', bn: 'লালবাগ', districtId: 'dhaka', zone: 'inside', aliases: ['lalbagh', 'lalbag', 'লালবাগ'] },
  { en: 'Hazaribagh', bn: 'হাজারীবাগ', districtId: 'dhaka', zone: 'inside', aliases: ['hazaribagh', 'hazaribag', 'হাজারীবাগ', 'হাজারিবাগ'] },
  { en: 'Kamrangirchar', bn: 'কামরাঙ্গীরচর', districtId: 'dhaka', zone: 'inside', aliases: ['kamrangirchar', 'কামরাঙ্গীরচর', 'কামরাঙ্গিরচর'] },
  { en: 'Zigatola', bn: 'জিগাতলা', districtId: 'dhaka', zone: 'inside', aliases: ['zigatola', 'jigatola', 'জিগাতলা'] },
  { en: 'Mohammadpur', bn: 'মোহাম্মদপুর', districtId: 'dhaka', zone: 'inside', aliases: ['mohammadpur', 'mohamadpur', 'muhammadpur', 'মোহাম্মদপুর', 'মোহম্মদপুর'] },
  { en: 'Adabor', bn: 'আদাবর', districtId: 'dhaka', zone: 'inside', aliases: ['adabor', 'adabar', 'আদাবর'] },
  { en: 'Shyamoli', bn: 'শ্যামলী', districtId: 'dhaka', zone: 'inside', aliases: ['shyamoli', 'shamoli', 'শ্যামলী', 'শ্যামলি'] },
  { en: 'Bosila', bn: 'বসিলা', districtId: 'dhaka', zone: 'inside', aliases: ['bosila', 'basila', 'বসিলা'] },
  { en: 'Agargaon', bn: 'আগারগাঁও', districtId: 'dhaka', zone: 'inside', aliases: ['agargaon', 'আগারগাঁও', 'আগারগাও'] },
  { en: 'Sher-e-Bangla Nagar', bn: 'শেরেবাংলা নগর', districtId: 'dhaka', zone: 'inside', aliases: ['sher e bangla nagar', 'shere bangla', 'শেরেবাংলা নগর'] },
  { en: 'Farmgate', bn: 'ফার্মগেট', districtId: 'dhaka', zone: 'inside', aliases: ['farmgate', 'farmget', 'ফার্মগেট'] },
  { en: 'Tejgaon', bn: 'তেজগাঁও', districtId: 'dhaka', zone: 'inside', aliases: ['tejgaon', 'তেজগাঁও', 'তেজগাও'] },
  { en: 'Karwan Bazar', bn: 'কারওয়ান বাজার', districtId: 'dhaka', zone: 'inside', aliases: ['karwan bazar', 'kawran bazar', 'কারওয়ান বাজার', 'কাওরান বাজার'] },
  { en: 'Mohakhali', bn: 'মহাখালী', districtId: 'dhaka', zone: 'inside', aliases: ['mohakhali', 'mahakhali', 'মহাখালী', 'মহাখালি'] },
  { en: 'Banani', bn: 'বনানী', districtId: 'dhaka', zone: 'inside', aliases: ['banani', 'বনানী', 'বনানি'] },
  { en: 'Gulshan', bn: 'গুলশান', districtId: 'dhaka', zone: 'inside', aliases: ['gulshan', 'গুলশান'] },
  { en: 'Niketan', bn: 'নিকেতন', districtId: 'dhaka', zone: 'inside', aliases: ['niketan', 'নিকেতন'] },
  { en: 'Baridhara', bn: 'বারিধারা', districtId: 'dhaka', zone: 'inside', aliases: ['baridhara', 'বারিধারা'] },
  { en: 'Bashundhara', bn: 'বসুন্ধরা', districtId: 'dhaka', zone: 'inside', aliases: ['bashundhara', 'basundhara', 'bashundhora', 'বসুন্ধরা', 'বসুন্ধরা আবাসিক'] },
  { en: 'Vatara', bn: 'ভাটারা', districtId: 'dhaka', zone: 'inside', aliases: ['vatara', 'bhatara', 'ভাটারা'] },
  { en: 'Badda', bn: 'বাড্ডা', districtId: 'dhaka', zone: 'inside', aliases: ['badda', 'বাড্ডা', 'মধ্য বাড্ডা', 'উত্তর বাড্ডা', 'দক্ষিণ বাড্ডা'] },
  { en: 'Aftabnagar', bn: 'আফতাবনগর', districtId: 'dhaka', zone: 'inside', aliases: ['aftabnagar', 'আফতাবনগর'] },
  { en: 'Rampura', bn: 'রামপুরা', districtId: 'dhaka', zone: 'inside', aliases: ['rampura', 'রামপুরা'] },
  { en: 'Banasree', bn: 'বনশ্রী', districtId: 'dhaka', zone: 'inside', aliases: ['banasree', 'bonosree', 'বনশ্রী', 'বনস্রী'] },
  { en: 'Khilgaon', bn: 'খিলগাঁও', districtId: 'dhaka', zone: 'inside', aliases: ['khilgaon', 'খিলগাঁও', 'খিলগাও'] },
  { en: 'Malibagh', bn: 'মালিবাগ', districtId: 'dhaka', zone: 'inside', aliases: ['malibagh', 'malibag', 'মালিবাগ'] },
  { en: 'Moghbazar', bn: 'মগবাজার', districtId: 'dhaka', zone: 'inside', aliases: ['moghbazar', 'mogbazar', 'মগবাজার'] },
  { en: 'Shantinagar', bn: 'শান্তিনগর', districtId: 'dhaka', zone: 'inside', aliases: ['shantinagar', 'santnagar', 'শান্তিনগর'] },
  { en: 'Kakrail', bn: 'কাকরাইল', districtId: 'dhaka', zone: 'inside', aliases: ['kakrail', 'কাকরাইল'] },
  { en: 'Eskaton', bn: 'ইস্কাটন', districtId: 'dhaka', zone: 'inside', aliases: ['eskaton', 'ইস্কাটন'] },
  { en: 'Banglamotor', bn: 'বাংলামোটর', districtId: 'dhaka', zone: 'inside', aliases: ['banglamotor', 'bangla motor', 'বাংলামোটর'] },
  { en: 'Shahbagh', bn: 'শাহবাগ', districtId: 'dhaka', zone: 'inside', aliases: ['shahbagh', 'shahbag', 'শাহবাগ'] },
  { en: 'Segunbagicha', bn: 'সেগুনবাগিচা', districtId: 'dhaka', zone: 'inside', aliases: ['segunbagicha', 'সেগুনবাগিচা'] },
  { en: 'Paltan', bn: 'পল্টন', districtId: 'dhaka', zone: 'inside', aliases: ['paltan', 'naya paltan', 'purana paltan', 'পল্টন', 'নয়াপল্টন'] },
  { en: 'Motijheel', bn: 'মতিঝিল', districtId: 'dhaka', zone: 'inside', aliases: ['motijheel', 'motijhil', 'মতিঝিল'] },
  { en: 'Gulistan', bn: 'গুলিস্তান', districtId: 'dhaka', zone: 'inside', aliases: ['gulistan', 'গুলিস্তান'] },
  { en: 'Wari', bn: 'ওয়ারী', districtId: 'dhaka', zone: 'inside', aliases: ['wari', 'ওয়ারী', 'ওয়ারী', 'ওয়ারি'] },
  { en: 'Sutrapur', bn: 'সূত্রাপুর', districtId: 'dhaka', zone: 'inside', aliases: ['sutrapur', 'সূত্রাপুর', 'সুত্রাপুর'] },
  { en: 'Gendaria', bn: 'গেন্ডারিয়া', districtId: 'dhaka', zone: 'inside', aliases: ['gendaria', 'গেন্ডারিয়া', 'গেন্ডারিয়া'] },
  { en: 'Puran Dhaka', bn: 'পুরান ঢাকা', districtId: 'dhaka', zone: 'inside', aliases: ['puran dhaka', 'old dhaka', 'chawkbazar', 'চকবাজার', 'পুরান ঢাকা'] },
  { en: 'Jatrabari', bn: 'যাত্রাবাড়ী', districtId: 'dhaka', zone: 'inside', aliases: ['jatrabari', 'যাত্রাবাড়ী', 'যাত্রাবাড়ী', 'যাত্রাবাড়ি'] },
  { en: 'Mugda', bn: 'মুগদা', districtId: 'dhaka', zone: 'inside', aliases: ['mugda', 'mugdapara', 'মুগদা'] },
  { en: 'Sabujbagh', bn: 'সবুজবাগ', districtId: 'dhaka', zone: 'inside', aliases: ['sabujbagh', 'basabo', 'বাসাবো', 'সবুজবাগ'] },
  { en: 'Shyampur', bn: 'শ্যামপুর', districtId: 'dhaka', zone: 'inside', aliases: ['shyampur', 'শ্যামপুর'] },
  { en: 'Kadamtali', bn: 'কদমতলী', districtId: 'dhaka', zone: 'inside', aliases: ['kadamtali', 'কদমতলী'] },
  { en: 'Demra', bn: 'ডেমরা', districtId: 'dhaka', zone: 'inside', aliases: ['demra', 'ডেমরা'] },
  { en: 'Uttara', bn: 'উত্তরা', districtId: 'dhaka', zone: 'inside', aliases: ['uttara', 'uttra', 'uttora', 'উত্তরা', 'উত্তারা'] },
  { en: 'Diabari', bn: 'দিয়াবাড়ি', districtId: 'dhaka', zone: 'inside', aliases: ['diabari', 'দিয়াবাড়ি', 'দিয়াবাড়ী'] },
  { en: 'Khilkhet', bn: 'খিলক্ষেত', districtId: 'dhaka', zone: 'inside', aliases: ['khilkhet', 'খিলক্ষেত'] },
  { en: 'Nikunja', bn: 'নিকুঞ্জ', districtId: 'dhaka', zone: 'inside', aliases: ['nikunja', 'nikunjo', 'নিকুঞ্জ'] },
  { en: 'Cantonment', bn: 'ক্যান্টনমেন্ট', districtId: 'dhaka', zone: 'inside', aliases: ['cantonment', 'dhaka cantonment', 'ক্যান্টনমেন্ট'] },
  { en: 'Uttarkhan', bn: 'উত্তরখান', districtId: 'dhaka', zone: 'inside', aliases: ['uttarkhan', 'uttar khan', 'উত্তরখান'] },
  { en: 'Dakshinkhan', bn: 'দক্ষিণখান', districtId: 'dhaka', zone: 'inside', aliases: ['dakshinkhan', 'dakshin khan', 'দক্ষিণখান'] },
  { en: 'Turag', bn: 'তুরাগ', districtId: 'dhaka', zone: 'inside', aliases: ['turag', 'তুরাগ'] },
  { en: 'Airport Dhaka', bn: 'বিমানবন্দর', districtId: 'dhaka', zone: 'inside', aliases: ['bimanbandar', 'বিমানবন্দর'] },

  // ---- Dhaka District Outside Metro (outside) ----
  { en: 'Savar', bn: 'সাভার', districtId: 'dhaka', zone: 'outside', aliases: ['savar', 'সাভার'] },
  { en: 'Ashulia', bn: 'আশুলিয়া', districtId: 'dhaka', zone: 'outside', aliases: ['ashulia', 'asulia', 'আশুলিয়া', 'আশুলিয়া'] },
  { en: 'Keraniganj', bn: 'কেরানীগঞ্জ', districtId: 'dhaka', zone: 'outside', aliases: ['keraniganj', 'keranigonj', 'কেরানীগঞ্জ', 'কেরাণীগঞ্জ', 'কেরানিগঞ্জ'] },
  { en: 'Dhamrai', bn: 'ধামরাই', districtId: 'dhaka', zone: 'outside', aliases: ['dhamrai', 'ধামরাই'] },
  { en: 'Dohar', bn: 'দোহার', districtId: 'dhaka', zone: 'outside', aliases: ['dohar', 'দোহার'] },
  { en: 'Nawabganj', bn: 'নবাবগঞ্জ', districtId: 'dhaka', zone: 'outside', aliases: ['nawabganj', 'নবাবগঞ্জ'] },

  // ---- Gazipur ----
  { en: 'Tongi', bn: 'টঙ্গী', districtId: 'gazipur', zone: 'outside', aliases: ['tongi', 'টঙ্গী', 'টংগী'] },
  { en: 'Joydebpur', bn: 'জয়দেবপুর', districtId: 'gazipur', zone: 'outside', aliases: ['joydebpur', 'জয়দেবপুর', 'জয়দেবপুর'] },
  { en: 'Kaliakair', bn: 'কালিয়াকৈর', districtId: 'gazipur', zone: 'outside', aliases: ['kaliakair', 'কালিয়াকৈর', 'কালিয়াকৈর'] },
  { en: 'Kapasia', bn: 'কাপাসিয়া', districtId: 'gazipur', zone: 'outside', aliases: ['kapasia', 'কাপাসিয়া', 'কাপাসিয়া'] },
  { en: 'Sreepur', bn: 'শ্রীপুর', districtId: 'gazipur', zone: 'outside', aliases: ['sreepur', 'sripur', 'শ্রীপুর'] },
  { en: 'Kaliganj', bn: 'কালীগঞ্জ', districtId: 'gazipur', zone: 'outside', aliases: ['kaliganj', 'কালীগঞ্জ', 'কালিগঞ্জ'] },
  { en: 'Konabari', bn: 'কোনাবাড়ী', districtId: 'gazipur', zone: 'outside', aliases: ['konabari', 'কোনাবাড়ী', 'কোনাবাড়ী'] },

  // ---- Narayanganj ----
  { en: 'Siddhirganj', bn: 'সিদ্ধিরগঞ্জ', districtId: 'narayanganj', zone: 'outside', aliases: ['siddhirganj', 'সিদ্ধিরগঞ্জ'] },
  { en: 'Fatullah', bn: 'ফতুল্লা', districtId: 'narayanganj', zone: 'outside', aliases: ['fatullah', 'ফতুল্লা'] },
  { en: 'Sonargaon', bn: 'সোনারগাঁও', districtId: 'narayanganj', zone: 'outside', aliases: ['sonargaon', 'সোনারগাঁও'] },
  { en: 'Rupganj', bn: 'রূপগঞ্জ', districtId: 'narayanganj', zone: 'outside', aliases: ['rupganj', 'রূপগঞ্জ', 'রুপগঞ্জ'] },
  { en: 'Araihazar', bn: 'আড়াইহাজার', districtId: 'narayanganj', zone: 'outside', aliases: ['araihazar', 'আড়াইহাজার', 'আড়াইহাজার'] },
  { en: 'Chashara', bn: 'চাষাড়া', districtId: 'narayanganj', zone: 'outside', aliases: ['chashara', 'chasara', 'চাষাড়া', 'চাষাঢ়া'] },

  // ---- Chattogram District & Division ----
  { en: 'Agrabad', bn: 'আগ্রাবাদ', districtId: 'chattogram', zone: 'outside', aliases: ['agrabad', 'আগ্রাবাদ'] },
  { en: 'Nasirabad', bn: 'নাসিরাবাদ', districtId: 'chattogram', zone: 'outside', aliases: ['nasirabad', 'নাসিরাবাদ'] },
  { en: 'Halishahar', bn: 'হালিশহর', districtId: 'chattogram', zone: 'outside', aliases: ['halishahar', 'হালিশহর'] },
  { en: 'Patenga', bn: 'পতেঙ্গা', districtId: 'chattogram', zone: 'outside', aliases: ['patenga', 'পতেঙ্গা'] },
  { en: 'Pahartali', bn: 'পাহাড়তলী', districtId: 'chattogram', zone: 'outside', aliases: ['pahartali', 'পাহাড়তলী', 'পাহাড়তলী'] },
  { en: 'Panchlaish', bn: 'পাঁচলাইশ', districtId: 'chattogram', zone: 'outside', aliases: ['panchlaish', 'পাঁচলাইশ'] },
  { en: 'Chandgaon', bn: 'চান্দগাঁও', districtId: 'chattogram', zone: 'outside', aliases: ['chandgaon', 'চান্দগাঁও'] },
  { en: 'Hathazari', bn: 'হাটহাজারী', districtId: 'chattogram', zone: 'outside', aliases: ['hathazari', 'হাটহাজারী'] },
  { en: 'Sitakunda', bn: 'সীতাকুণ্ড', districtId: 'chattogram', zone: 'outside', aliases: ['sitakunda', 'সীতাকুণ্ড', 'সীতাকুন্ড'] },
  { en: 'Mirsharai', bn: 'মীরসরাই', districtId: 'chattogram', zone: 'outside', aliases: ['mirsharai', 'মীরসরাই'] },
  { en: 'Patiya', bn: 'পটিয়া', districtId: 'chattogram', zone: 'outside', aliases: ['patiya', 'পটিয়া', 'পটিয়া'] },
  { en: 'Raozan', bn: 'রাউজান', districtId: 'chattogram', zone: 'outside', aliases: ['raozan', 'রাউজান'] },
  { en: 'Rangunia', bn: 'রাঙ্গুনিয়া', districtId: 'chattogram', zone: 'outside', aliases: ['rangunia', 'রাঙ্গুনিয়া', 'রাঙ্গুনিয়া'] },
  { en: 'Anwara', bn: 'আনোয়ারা', districtId: 'chattogram', zone: 'outside', aliases: ['anwara', 'আনোয়ারা', 'আনোয়ারা'] },
  { en: 'Satkania', bn: 'সাতকানিয়া', districtId: 'chattogram', zone: 'outside', aliases: ['satkania', 'সাতকানিয়া', 'সাতকানিয়া'] },
  { en: 'Lohagara', bn: 'লোহাগাড়া', districtId: 'chattogram', zone: 'outside', aliases: ['lohagara', 'লোহাগাড়া', 'লোহাগাড়া'] },
  { en: 'Boalkhali', bn: 'বোয়ালখালী', districtId: 'chattogram', zone: 'outside', aliases: ['boalkhali', 'বোয়ালখালী', 'বোয়ালখালী'] },
  { en: 'Teknaf', bn: 'টেকনাফ', districtId: 'coxsbazar', zone: 'outside', aliases: ['teknaf', 'টেকনাফ'] },
  { en: 'Ukhia', bn: 'উখিয়া', districtId: 'coxsbazar', zone: 'outside', aliases: ['ukhia', 'ukhiya', 'উখিয়া', 'উখিয়া'] },
  { en: 'Chakaria', bn: 'চকরিয়া', districtId: 'coxsbazar', zone: 'outside', aliases: ['chakaria', 'চকরিয়া', 'চকরিয়া'] },
  { en: 'Daudkandi', bn: 'দাউদকান্দি', districtId: 'cumilla', zone: 'outside', aliases: ['daudkandi', 'দাউদকান্দি'] },
  { en: 'Laksam', bn: 'লাকসাম', districtId: 'cumilla', zone: 'outside', aliases: ['laksam', 'লাকসাম'] },
  { en: 'Chauddagram', bn: 'চৌদ্দগ্রাম', districtId: 'cumilla', zone: 'outside', aliases: ['chauddagram', 'চৌদ্দগ্রাম'] },
  { en: 'Debidwar', bn: 'দেবিদ্বার', districtId: 'cumilla', zone: 'outside', aliases: ['debidwar', 'দেবিদ্বার'] },
  { en: 'Chandina', bn: 'চান্দিনা', districtId: 'cumilla', zone: 'outside', aliases: ['chandina', 'চান্দিনা'] },
  { en: 'Muradnagar', bn: 'মুরাদনগর', districtId: 'cumilla', zone: 'outside', aliases: ['muradnagar', 'মুরাদনগর'] },
  { en: 'Burichang', bn: 'বুড়িচং', districtId: 'cumilla', zone: 'outside', aliases: ['burichang', 'বুড়িচং', 'বুড়িচং'] },
  { en: 'Chhagalnaiya', bn: 'ছাগলনাইয়া', districtId: 'feni', zone: 'outside', aliases: ['chhagalnaiya', 'ছাগলনাইয়া', 'ছাগলনাইয়া'] },
  { en: 'Daganbhuiyan', bn: 'দাগনভূঞা', districtId: 'feni', zone: 'outside', aliases: ['daganbhuiyan', 'দাগনভূঞা'] },
  { en: 'Sonagazi', bn: 'সোনাগাজী', districtId: 'feni', zone: 'outside', aliases: ['sonagazi', 'সোনাগাজী'] },
  { en: 'Maijdee', bn: 'মাইজদী', districtId: 'noakhali', zone: 'outside', aliases: ['maijdee', 'মাইজদী'] },
  { en: 'Chowmuhani', bn: 'চৌমুহনী', districtId: 'noakhali', zone: 'outside', aliases: ['chowmuhani', 'চৌমুহনী'] },
  { en: 'Begumganj', bn: 'বেগমগঞ্জ', districtId: 'noakhali', zone: 'outside', aliases: ['begumganj', 'বেগমগঞ্জ'] },
  { en: 'Chatkhil', bn: 'চাটখিল', districtId: 'noakhali', zone: 'outside', aliases: ['chatkhil', 'চাটখিল'] },
  { en: 'Hatiya', bn: 'হাতিয়া', districtId: 'noakhali', zone: 'outside', aliases: ['hatiya', 'হাতিয়া', 'হাতিয়া'] },
  { en: 'Senbagh', bn: 'সেনবাগ', districtId: 'noakhali', zone: 'outside', aliases: ['senbagh', 'সেনবাগ'] },
  { en: 'Hajiganj', bn: 'হাজীগঞ্জ', districtId: 'chandpur', zone: 'outside', aliases: ['hajiganj', 'হাজীগঞ্জ', 'হাজিগঞ্জ'] },
  { en: 'Matlab', bn: 'মতলব', districtId: 'chandpur', zone: 'outside', aliases: ['matlab', 'মতলব'] },
  { en: 'Ashuganj', bn: 'আশুগঞ্জ', districtId: 'brahmanbaria', zone: 'outside', aliases: ['ashuganj', 'আশুগঞ্জ'] },
  { en: 'Kasba', bn: 'কসবা', districtId: 'brahmanbaria', zone: 'outside', aliases: ['kasba', 'কসবা'] },
  { en: 'Nabinagar', bn: 'নবীনগর', districtId: 'brahmanbaria', zone: 'outside', aliases: ['nabinagar', 'নবীনগর'] },
  { en: 'Raipur', bn: 'রায়পুর', districtId: 'lakshmipur', zone: 'outside', aliases: ['raipur', 'রায়পুর', 'রায়পুর'] },
  { en: 'Ramganj', bn: 'রামগঞ্জ', districtId: 'lakshmipur', zone: 'outside', aliases: ['ramganj', 'রামগঞ্জ'] },

  // ---- Sylhet Division ----
  { en: 'Zindabazar', bn: 'জিন্দাবাজার', districtId: 'sylhet', zone: 'outside', aliases: ['zindabazar', 'jindabazar', 'জিন্দাবাজার'] },
  { en: 'Amberkhana', bn: 'আম্বরখানা', districtId: 'sylhet', zone: 'outside', aliases: ['amberkhana', 'ambarkhana', 'আম্বরখানা'] },
  { en: 'Beanibazar', bn: 'বিয়ানীবাজার', districtId: 'sylhet', zone: 'outside', aliases: ['beanibazar', 'bianibazar', 'বিয়ানীবাজার', 'বিয়ানীবাজার'] },
  { en: 'Golapganj', bn: 'গোলাপগঞ্জ', districtId: 'sylhet', zone: 'outside', aliases: ['golapganj', 'গোলাপগঞ্জ'] },
  { en: 'Bishwanath', bn: 'বিশ্বনাথ', districtId: 'sylhet', zone: 'outside', aliases: ['bishwanath', 'বিশ্বনাথ'] },
  { en: 'Sreemangal', bn: 'শ্রীমঙ্গল', districtId: 'moulvibazar', zone: 'outside', aliases: ['sreemangal', 'srimangal', 'শ্রীমঙ্গল'] },
  { en: 'Kulaura', bn: 'কুলাউড়া', districtId: 'moulvibazar', zone: 'outside', aliases: ['kulaura', 'কুলাউড়া', 'কুলাউড়া'] },
  { en: 'Barlekha', bn: 'বড়লেখা', districtId: 'moulvibazar', zone: 'outside', aliases: ['barlekha', 'বড়লেখা', 'বড়লেখা'] },
  { en: 'Nabiganj', bn: 'নবীগঞ্জ', districtId: 'habiganj', zone: 'outside', aliases: ['nabiganj', 'নবীগঞ্জ'] },
  { en: 'Chunarughat', bn: 'চুনারুঘাট', districtId: 'habiganj', zone: 'outside', aliases: ['chunarughat', 'চুনারুঘাট'] },
  { en: 'Chhatak', bn: 'ছাতক', districtId: 'sunamganj', zone: 'outside', aliases: ['chhatak', 'ছাতক'] },
  { en: 'Jagannathpur', bn: 'জগন্নাথপুর', districtId: 'sunamganj', zone: 'outside', aliases: ['jagannathpur', 'জগন্নাথপুর'] },

  // ---- Rajshahi Division ----
  { en: 'Boalia', bn: 'বোয়ালিয়া', districtId: 'rajshahi', zone: 'outside', aliases: ['boalia', 'বোয়ালিয়া', 'বোয়ালিয়া'] },
  { en: 'Motihar', bn: 'মতিহার', districtId: 'rajshahi', zone: 'outside', aliases: ['motihar', 'মতিহার'] },
  { en: 'Godagari', bn: 'গোদাগাড়ী', districtId: 'rajshahi', zone: 'outside', aliases: ['godagari', 'গোদাগাড়ী', 'গোদাগাড়ী'] },
  { en: 'Puthia', bn: 'পুঠিয়া', districtId: 'rajshahi', zone: 'outside', aliases: ['puthia', 'পুঠিয়া', 'পুঠিয়া'] },
  { en: 'Bagmara', bn: 'বাগমারা', districtId: 'rajshahi', zone: 'outside', aliases: ['bagmara', 'বাগমারা'] },
  { en: 'Ishwardi', bn: 'ঈশ্বরদী', districtId: 'pabna', zone: 'outside', aliases: ['ishwardi', 'ishurdi', 'ঈশ্বরদী'] },
  { en: 'Ullapara', bn: 'উল্লাপাড়া', districtId: 'sirajganj', zone: 'outside', aliases: ['ullapara', 'উল্লাপাড়া', 'উল্লাপাড়া'] },
  { en: 'Shahjadpur', bn: 'শাহজাদপুর', districtId: 'sirajganj', zone: 'outside', aliases: ['shahjadpur', 'শাহজাদপুর'] },
  { en: 'Singra', bn: 'সিংড়া', districtId: 'natore', zone: 'outside', aliases: ['singra', 'সিংড়া', 'সিংড়া'] },
  { en: 'Shibganj', bn: 'শিবগঞ্জ', districtId: 'bogura', zone: 'outside', aliases: ['shibganj', 'শিবগঞ্জ'] },
  { en: 'Sherpur Bogura', bn: 'শেরপুর', districtId: 'bogura', zone: 'outside', aliases: [] },

  // ---- Khulna Division ----
  { en: 'Sonadanga', bn: 'সোনাডাঙ্গা', districtId: 'khulna', zone: 'outside', aliases: ['sonadanga', 'সোনাডাঙ্গা'] },
  { en: 'Khalishpur', bn: 'খালিশপুর', districtId: 'khulna', zone: 'outside', aliases: ['khalishpur', 'খালিশপুর'] },
  { en: 'Daulatpur', bn: 'দৌলতপুর', districtId: 'khulna', zone: 'outside', aliases: ['daulatpur', 'দৌলতপুর'] },
  { en: 'Dumuria', bn: 'ডুমুরিয়া', districtId: 'khulna', zone: 'outside', aliases: ['dumuria', 'ডুমুরিয়া', 'ডুমুরিয়া'] },
  { en: 'Benapole', bn: 'বেনাপোল', districtId: 'jashore', zone: 'outside', aliases: ['benapole', 'বেনাপোল'] },
  { en: 'Jhikargachha', bn: 'ঝিকরগাছা', districtId: 'jashore', zone: 'outside', aliases: ['jhikargachha', 'ঝিকরগাছা'] },
  { en: 'Abhaynagar', bn: 'অভয়নগর', districtId: 'jashore', zone: 'outside', aliases: ['abhaynagar', 'অভয়নগর', 'অভয়নগর'] },
  { en: 'Kumarkhali', bn: 'কুমারখালী', districtId: 'kushtia', zone: 'outside', aliases: ['kumarkhali', 'কুমারখালী'] },
  { en: 'Bheramara', bn: 'ভেড়ামারা', districtId: 'kushtia', zone: 'outside', aliases: ['bheramara', 'ভেড়ামারা', 'ভেড়ামারা'] },
  { en: 'Mongla', bn: 'মোংলা', districtId: 'bagerhat', zone: 'outside', aliases: ['mongla', 'মোংলা', 'মংলা'] },
  { en: 'Kalaroa', bn: 'কলারোয়া', districtId: 'satkhira', zone: 'outside', aliases: ['kalaroa', 'কলারোয়া', 'কলারোয়া'] },

  // ---- Barishal & Rangpur & Mymensingh ----
  { en: 'Gournadi', bn: 'গৌরনদী', districtId: 'barishal', zone: 'outside', aliases: ['gournadi', 'গৌরনদী'] },
  { en: 'Bakerganj', bn: 'বাকেরগঞ্জ', districtId: 'barishal', zone: 'outside', aliases: ['bakerganj', 'বাকেরগঞ্জ'] },
  { en: 'Kuakata', bn: 'কুয়াকাটা', districtId: 'patuakhali', zone: 'outside', aliases: ['kuakata', 'কুয়াকাটা', 'কুয়াকাটা'] },
  { en: 'Kalapara', bn: 'কলাপাড়া', districtId: 'patuakhali', zone: 'outside', aliases: ['kalapara', 'কলাপাড়া', 'কলাপাড়া'] },
  { en: 'Parbatipur', bn: 'পার্বতীপুর', districtId: 'dinajpur', zone: 'outside', aliases: ['parbatipur', 'পার্বতীপুর'] },
  { en: 'Saidpur', bn: 'সৈয়দপুর', districtId: 'nilphamari', zone: 'outside', aliases: ['saidpur', 'syedpur', 'সৈয়দপুর', 'সৈয়দপুর'] },
  { en: 'Mithapukur', bn: 'মিঠাপুকুর', districtId: 'rangpur', zone: 'outside', aliases: ['mithapukur', 'মিঠাপুকুর'] },
  { en: 'Trishal', bn: 'ত্রিশাল', districtId: 'mymensingh', zone: 'outside', aliases: ['trishal', 'ত্রিশাল'] },
  { en: 'Bhaluka', bn: 'ভালুকা', districtId: 'mymensingh', zone: 'outside', aliases: ['bhaluka', 'ভালুকা'] },
  { en: 'Gafargaon', bn: 'গফরগাঁও', districtId: 'mymensingh', zone: 'outside', aliases: ['gafargaon', 'গফরগাঁও'] },
  { en: 'Bhairab', bn: 'ভৈরব', districtId: 'kishoreganj', zone: 'outside', aliases: ['bhairab', 'ভৈরব'] },
  { en: 'Mirzapur', bn: 'মির্জাপুর', districtId: 'tangail', zone: 'outside', aliases: ['mirzapur', 'মির্জাপুর'] },
  { en: 'Madhupur', bn: 'মধুপুর', districtId: 'tangail', zone: 'outside', aliases: ['madhupur', 'মধুপুর'] },
  { en: 'Sreenagar', bn: 'শ্রীনগর', districtId: 'munshiganj', zone: 'outside', aliases: ['sreenagar', 'শ্রীনগর'] },
  { en: 'Bhanga', bn: 'ভাঙ্গা', districtId: 'faridpur', zone: 'outside', aliases: ['bhanga', 'ভাঙ্গা', 'ভাংগা'] },
  { en: 'Madhabdi', bn: 'মাধবদী', districtId: 'narsingdi', zone: 'outside', aliases: ['madhabdi', 'মাধবদী'] },
  { en: 'Palash', bn: 'পলাশ', districtId: 'narsingdi', zone: 'outside', aliases: ['palash', 'পলাশ'] },
];
