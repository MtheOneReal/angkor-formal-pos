// Khmer display names for expense categories (the stored name stays in English so reports and imports keep working).
const KM = {
  'startup cost': 'ចំណាយចាប់ផ្តើម', 'startup costs': 'ចំណាយចាប់ផ្តើម', 'workers meals': 'អាហារបុគ្គលិក', 'worker meals': 'អាហារបុគ្គលិក', 'staff meals': 'អាហារបុគ្គលិក',
  'delivery': 'ដឹកជញ្ជូន', 'plastic bag': 'ថង់ផ្លាស្ទិក', 'electricity': 'ភ្លើង', 'water': 'ទឹក', 'rental': 'ជួលទីតាំង', 'rent': 'ជួលទីតាំង', 'salary': 'ប្រាក់ខែ', 'internet': 'អ៊ីនធឺណិត', 'other': 'ផ្សេងៗ', 'others': 'ផ្សេងៗ',
  'advertising': 'ផ្សាយពាណិជ្ជកម្ម', 'marketing': 'ទីផ្សារ', 'transport': 'ដឹកជញ្ជូន', 'transportation': 'ធ្វើដំណើរ', 'food': 'អាហារ', 'meals': 'អាហារ', 'repair': 'ជួសជុល', 'repairs': 'ជួសជុល', 'maintenance': 'ថែទាំ',
  'fabric': 'ក្រណាត់', 'tailoring': 'កាត់ដេរ', 'packaging': 'វេចខ្ចប់', 'supplies': 'សម្ភារៈ', 'office supplies': 'សម្ភារៈការិយាល័យ', 'stationery': 'ក្រដាស និងសម្ភារៈ', 'cleaning': 'សម្អាត', 'laundry': 'បោកអ៊ុត',
  'phone': 'ទូរស័ព្ទ', 'fuel': 'សាំង', 'parking': 'ចតរថយន្ត', 'tax': 'ពន្ធ', 'taxes': 'ពន្ធ', 'insurance': 'ធានារ៉ាប់រង', 'bonus': 'ប្រាក់រង្វាន់', 'commission': 'កម្រៃជើងសា', 'utilities': 'សេវាសាធារណូបភោគ', 'equipment': 'ឧបករណ៍',
  'software': 'កម្មវិធី', 'subscription': 'ការជាវ', 'bank fee': 'ថ្លៃធនាគារ', 'bank fees': 'ថ្លៃធនាគារ', 'security': 'សន្តិសុខ', 'uniform': 'ឯកសណ្ឋាន', 'training': 'បណ្តុះបណ្តាល', 'wifi': 'វ៉ាយហ្វាយ', 'garbage': 'សំរាម', 'trash': 'សំរាម',
  'accessories': 'គ្រឿងបន្ថែម', 'hanger': 'ក្រវ៉ាត់ព្យួរ', 'hangers': 'ក្រវ៉ាត់ព្យួរ', 'gift': 'អំណោយ', 'entertainment': 'ទទួលភ្ញៀវ', 'cash advance': 'ខ្ចីប្រាក់មុន', 'advance': 'ខ្ចីប្រាក់មុន', 'purchase': 'ទិញទំនិញ', 'stock': 'ទិញស្តុក', 'inventory': 'ស្តុក',
};
export function catLabel(name, km) { if (!km || !name) return name; return KM[String(name).trim().toLowerCase()] || name; }
