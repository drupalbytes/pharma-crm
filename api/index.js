const express = require('express');
const initSqlJs = require('sql.js/dist/sql-asm.js');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const IS_VERCEL = Boolean(process.env.VERCEL);
const DB_FILE = IS_VERCEL
  ? path.join('/tmp', 'pharma_crm.db')
  : path.join(__dirname, '..', 'pharma_crm.db');
const GEOFENCE_RADIUS_METERS = 10;

// Allow large JSON payloads so custom E-Detailing images (base64) can be uploaded via UI
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

let db;
let dbReadyPromise = null;

function saveDB() {
  try {
    const data = db.export();
    fs.writeFileSync(DB_FILE, Buffer.from(data));
  } catch (err) {
    console.error('DB save warning:', err.message);
  }
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryGet(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length ? rows[0] : null;
}

function runSql(sql, params = []) {
  db.run(sql, params);
  saveDB();
}

function getDistanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return +(R * c).toFixed(2);
}

const DEMO_KYC_DATA = [
  ['admin', '1988-10-09', '2020-01-15', '9835010001', '451289630001', 'AABPK1001A'],
  ['nsm_alok', '1978-12-17', '2021-03-10', '9835010002', '451289630002', 'AABPS1002B'],
  ['zsm_rajesh', '1982-08-25', '2021-07-01', '9835010003', '451289630003', 'AABPM1003C'],
  ['rsm_sanjay', '1985-11-14', '2022-02-15', '9835010004', '451289630004', 'AABPT1004D'],
  ['asm_vikash', '1989-02-20', '2022-09-01', '9835010005', '451289630005', 'AABPJ1005E'],
  ['mr_amit', '1994-06-18', '2023-05-10', '9835010006', '451289630006', 'AABPK1006F'],
  ['mr_rahul', '1995-09-05', '2023-08-20', '9835010007', '451289630007', 'AABPS1007G'],
  ['mr_deepak', '1993-12-30', '2024-01-05', '9835010008', '451289630008', 'AABPT1008H'],
  ['mr_sonu', '1996-03-22', '2024-06-15', '9835010009', '451289630009', 'AABPS1009J'],
  ['mr_priya', '1997-07-11', '2024-11-01', '9835010010', '451289630010', 'AABPK1010K']
];

async function initDatabase() {
  if (db) return;
  if (!dbReadyPromise) {
    dbReadyPromise = (async () => {
      const SQL = await initSqlJs();

      if (fs.existsSync(DB_FILE)) {
        const fileBuffer = fs.readFileSync(DB_FILE);
        db = new SQL.Database(fileBuffer);
      } else {
        db = new SQL.Database();
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL,
          full_name TEXT NOT NULL,
          gender TEXT DEFAULT 'Male',
          role TEXT NOT NULL,
          reports_to TEXT,
          territory TEXT,
          dob TEXT DEFAULT '',
          doj TEXT DEFAULT '',
          mobile TEXT DEFAULT '',
          aadhar_no TEXT DEFAULT '',
          pan_no TEXT DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          salt TEXT,
          hsn_code TEXT DEFAULT '3004',
          batch_no TEXT NOT NULL,
          expiry_date TEXT NOT NULL,
          mrp REAL NOT NULL,
          ptr REAL NOT NULL,
          gst_percent REAL DEFAULT 12,
          stock_qty INTEGER DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS edetail_slides (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          image_data TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS parties (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          type TEXT NOT NULL,
          name TEXT NOT NULL,
          area TEXT NOT NULL,
          contact TEXT,
          specialty_or_gst TEXT,
          dl_no TEXT,
          mapped_chemist_id INTEGER,
          mapped_stockist_id INTEGER,
          latitude REAL,
          longitude REAL
        );
        CREATE TABLE IF NOT EXISTS dcr_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          mr_name TEXT NOT NULL,
          party_name TEXT NOT NULL,
          visit_date TEXT NOT NULL,
          visit_time TEXT,
          latitude REAL,
          longitude REAL,
          distance_meters REAL,
          gps_accuracy TEXT,
          detailed_products TEXT,
          samples_given TEXT,
          remarks TEXT
        );
        CREATE TABLE IF NOT EXISTS tour_plans (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          staff_name TEXT NOT NULL,
          role TEXT NOT NULL,
          plan_month TEXT NOT NULL,
          tour_date TEXT NOT NULL,
          station_type TEXT NOT NULL,
          transport_mode TEXT NOT NULL,
          route_area TEXT NOT NULL,
          planned_doctors TEXT,
          status TEXT DEFAULT 'Pending'
        );
        CREATE TABLE IF NOT EXISTS attendance (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          staff_name TEXT NOT NULL,
          role TEXT NOT NULL,
          att_date TEXT NOT NULL,
          punch_in TEXT NOT NULL,
          punch_out TEXT,
          gps_coords TEXT,
          status TEXT DEFAULT 'Present'
        );
        CREATE TABLE IF NOT EXISTS leaves (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          staff_name TEXT NOT NULL,
          role TEXT NOT NULL,
          leave_type TEXT NOT NULL,
          from_date TEXT NOT NULL,
          to_date TEXT NOT NULL,
          reason TEXT,
          status TEXT DEFAULT 'Pending'
        );
        CREATE TABLE IF NOT EXISTS invoices (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_no TEXT NOT NULL,
          party_name TEXT NOT NULL,
          order_date TEXT NOT NULL,
          sub_total REAL NOT NULL,
          gst_total REAL NOT NULL,
          grand_total REAL NOT NULL,
          items_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          party_name TEXT NOT NULL,
          amount REAL NOT NULL,
          mode TEXT NOT NULL,
          payment_date TEXT NOT NULL,
          ref_no TEXT
        );
      `);

      // Safe migrations for older DB files
      const migrations = [
        "ALTER TABLE users ADD COLUMN gender TEXT DEFAULT 'Male'",
        "ALTER TABLE users ADD COLUMN dob TEXT DEFAULT ''",
        "ALTER TABLE users ADD COLUMN doj TEXT DEFAULT ''",
        "ALTER TABLE users ADD COLUMN mobile TEXT DEFAULT ''",
        "ALTER TABLE users ADD COLUMN aadhar_no TEXT DEFAULT ''",
        "ALTER TABLE users ADD COLUMN pan_no TEXT DEFAULT ''",
        "ALTER TABLE dcr_logs ADD COLUMN detailed_products TEXT",
        "ALTER TABLE parties ADD COLUMN mapped_chemist_id INTEGER",
        "ALTER TABLE parties ADD COLUMN mapped_stockist_id INTEGER"
      ];
      for (const sql of migrations) {
        try {
          db.exec(sql);
          saveDB();
        } catch (e) {}
      }

      const userCount = queryGet("SELECT COUNT(*) AS count FROM users");
      if (!userCount || userCount.count === 0) {
        db.exec(`
          INSERT INTO users (username, password, full_name, gender, role, reports_to, territory, dob, doj, mobile, aadhar_no, pan_no) VALUES 
            ('admin', '1234', 'Ranjan Kumar (MD / Admin)', 'Male', 'Admin', 'Board of Directors', 'All India Corporate HQ', '1988-10-09', '2020-01-15', '9835010001', '451289630001', 'AABPK1001A'),
            ('nsm_alok', '1234', 'Dr. Alok Sinha (NSM / VP Sales)', 'Male', 'NSM', 'Ranjan Kumar (MD / Admin)', 'Pan India Operations', '1978-12-17', '2021-03-10', '9835010002', '451289630002', 'AABPS1002B'),
            ('zsm_rajesh', '1234', 'Rajesh Mishra (ZSM)', 'Male', 'ZSM', 'Dr. Alok Sinha (NSM / VP Sales)', 'East Zone (Bihar & Jharkhand)', '1982-08-25', '2021-07-01', '9835010003', '451289630003', 'AABPM1003C'),
            ('rsm_sanjay', '1234', 'Sanjay Tiwari (RSM)', 'Male', 'RSM', 'Rajesh Mishra (ZSM)', 'Tirhut & Mithila Region', '1985-11-14', '2022-02-15', '9835010004', '451289630004', 'AABPT1004D'),
            ('asm_vikash', '1234', 'Vikash Jha (ASM)', 'Male', 'ASM', 'Sanjay Tiwari (RSM)', 'Muzaffarpur - Sitamarhi Division', '1989-02-20', '2022-09-01', '9835010005', '451289630005', 'AABPJ1005E'),
            ('mr_amit', '1234', 'Amit Kumar', 'Male', 'MR', 'Vikash Jha (ASM)', 'Juran Chapra - Brahmpura HQ', '1994-06-18', '2023-05-10', '9835010006', '451289630006', 'AABPK1006F'),
            ('mr_rahul', '1234', 'Rahul Singh', 'Male', 'MR', 'Vikash Jha (ASM)', 'Mithanpura - Saraiya Ex-HQ', '1995-09-05', '2023-08-20', '9835010007', '451289630007', 'AABPS1007G'),
            ('mr_deepak', '1234', 'Deepak Thakur', 'Male', 'MR', 'Vikash Jha (ASM)', 'Bhagwanpur - Motipur Ex-HQ', '1993-12-30', '2024-01-05', '9835010008', '451289630008', 'AABPT1008H'),
            ('mr_sonu', '1234', 'Sonu Srivastava', 'Male', 'MR', 'Vikash Jha (ASM)', 'Sitamarhi - Dumra Outstation', '1996-03-22', '2024-06-15', '9835010009', '451289630009', 'AABPS1009J'),
            ('mr_priya', '1234', 'Priya Kumari', 'Female', 'MR', 'Vikash Jha (ASM)', 'Collectorate - Kalyani HQ', '1997-07-11', '2024-11-01', '9835010010', '451289630010', 'AABPK1010K');

          INSERT INTO products (name, salt, hsn_code, batch_no, expiry_date, mrp, ptr, gst_percent, stock_qty) VALUES 
            ('Rabansh-DSR Capsules', 'Rabeprazole 20mg + Domperidone 30mg SR', '3004', 'RBD-101', '2027-09-30', 145.00, 102.00, 12, 950),
            ('Acerag-SP Tablets', 'Aceclofenac 100mg + Paracetamol 325mg + Serratiopeptidase 15mg', '3004', 'ASP-204', '2027-07-15', 118.00, 82.00, 12, 840),
            ('Sonavit-S Syrup', 'Multivitamin, Multiminerals & Antioxidants Syrup (200ml)', '3004', 'SVS-311', '2027-05-20', 165.00, 115.00, 18, 510),
            ('Sonavit-L Syrup', 'Lycopene, L-Lysine, Multivitamin & Zinc Syrup (200ml)', '3004', 'SVL-409', '2027-02-10', 175.00, 122.00, 18, 460),
            ('Sona-DX Syrup', 'Dextromethorphan HBr + Phenylephrine + CPM Cough Syrup', '3004', 'SDX-118', '2026-12-28', 112.00, 78.00, 12, 290),
            ('Lakzex Syrup', 'Lactulose Solution USP 10g/15ml Laxative (200ml)', '3004', 'LKZ-502', '2027-11-30', 225.00, 158.00, 12, 580),
            ('AmoxTan-CV 625LB Tablets', 'Amoxicillin 500mg + Clavulanic Acid 125mg + Lactic Acid Bacillus', '3004', 'AMX-625', '2027-01-22', 238.00, 168.00, 12, 620);

          INSERT INTO parties (id, type, name, area, contact, specialty_or_gst, dl_no, latitude, longitude) VALUES 
            (1, 'Chemist', 'Maa Tara Medical Hall', 'Juran Chapra, Muzaffarpur', '9431098765', '10AABCM9603R1ZM', 'BR-MZP-20B/1142', 26.122500, 85.378900),
            (2, 'Chemist', 'Arvind Medico', 'Ahiyapur, Muzaffarpur', '9835188421', '10AABCA4412P1Z8', 'BR-MZP-20B/1405', 26.142100, 85.393400),
            (3, 'Chemist', 'Chaudhary Drugs', 'Purani Bazar, Muzaffarpur', '9431277510', '10AABCC7721Q1Z3', 'BR-MZP-20B/1622', 26.126400, 85.387900),
            (4, 'Chemist', 'City Care Pharmacy', 'Aghoria Bazar, Muzaffarpur', '9123456780', '10AAFCC4321B1Z5', 'BR-MZP-20B/1988', 26.108900, 85.384200),
            (5, 'Chemist', 'Injection Care', 'Juran Chapra Road No. 1, Muzaffarpur', '9934266190', '10AABCI5519L1Z1', 'BR-MZP-20B/2104', 26.123000, 85.379800),
            (6, 'Chemist', 'Chankya Medical Hall', 'Bhagwanpur, Muzaffarpur', '9934077189', '10AABCC8821K1Z4', 'BR-MZP-20B/2215', 26.114500, 85.368100),
            (7, 'Chemist', 'Chandramukhi Medical Store', 'Mithanpura, Muzaffarpur', '9934279312', '10AABCC9912M1Z2', 'BR-MZP-20B/2308', 26.119200, 85.391500),
            (8, 'Chemist', 'Janakpur Road Medical Store', 'Dumra, Sitamarhi', '9431882101', '10AABCJ6612M1Z4', 'BR-STM-20B/0412', 26.581200, 85.498800),
            (9, 'Chemist', 'Motipur Drug House', 'Station Road, Motipur', '9835882102', '10AABCM7723N1Z6', 'BR-MZP-20B/2419', 26.261000, 85.174500),
            (10, 'Chemist', 'Saraiya Medical Hall', 'Saraiya Chowk, Saraiya', '9934882103', '10AABCS8834P1Z2', 'BR-MZP-20B/2530', 26.052800, 85.131200),
            (11, 'Stockist', 'National Pharma', 'Juran Chapra Main Road, Muzaffarpur', '9431055101', '10AABCN2727Q1Z0', 'BR-MZP-21B/0112', 26.122300, 85.379400),
            (12, 'Stockist', 'Varun Drug Agency', 'Motijheel, Muzaffarpur', '9835055102', '10AABCV3318K1Z4', 'BR-MZP-21B/0245', 26.120200, 85.386100),
            (13, 'Stockist', 'Perfect Medical Agency', 'Kalyani, Muzaffarpur', '9934055103', '10AABCP8812M1Z7', 'BR-MZP-21B/0389', 26.121000, 85.389500),
            (14, 'Stockist', 'V K Pharma & Enterprises', 'Saraiyaganj, Muzaffarpur', '9123055104', '10AABCV9941D1Z2', 'BR-MZP-21B/0514', 26.125500, 85.385200),
            (15, 'Stockist', 'Tirhut Pharma Distributors', 'Bhagwanpur, Muzaffarpur', '9835455105', '10AAACT2727Q1Z9', 'BR-MZP-21B/0678', 26.114800, 85.368500),
            (16, 'Stockist', 'Deepak Medicines', 'Brahmapura, Muzaffarpur', '9431455106', '10AABCD4419R1Z3', 'BR-MZP-21B/0712', 26.131000, 85.374500),
            (17, 'Stockist', 'A R Medicine', 'Saraiyaganj Tower, Muzaffarpur', '9431266703', '10AABCA5528S1Z6', 'BR-MZP-21B/0745', 26.126000, 85.386500),
            (18, 'Stockist', 'Mithila Pharma Distributors', 'Mehsaul Chowk, Sitamarhi', '9431995501', '10AABCM9123R1Z8', 'BR-STM-21B/0198', 26.594100, 85.491000),
            (19, 'Stockist', 'Tirhut Valley Pharma', 'NH-28 Bazar, Motipur', '9835995502', '10AABCT9234S1Z5', 'BR-MZP-21B/0812', 26.258500, 85.177200),
            (20, 'Stockist', 'Vaishali Highway Distributors', 'Rewa Road, Saraiya', '9123995503', '10AABCV9345T1Z1', 'BR-MZP-21B/0895', 26.055100, 85.127500);

          INSERT INTO parties (id, type, name, area, contact, specialty_or_gst, dl_no, mapped_chemist_id, mapped_stockist_id, latitude, longitude) VALUES 
            (21, 'Doctor', 'Dr. Narendra Kishore Singh', 'Bhagwanpur, Muzaffarpur', '9835011201', 'General Physician (MD)', '-', 6, 15, 26.114200, 85.367800),
            (22, 'Doctor', 'Dr. Nishindra Kinjalk', 'Juran Chapra, Muzaffarpur', '9431211202', 'Senior Physician (MD)', '-', 1, 11, 26.122800, 85.379200),
            (23, 'Doctor', 'Dr. Ajay Kumar', 'Juran Chapra Road No. 2, Muzaffarpur', '9835211203', 'General Physician (MBBS, MD)', '-', 5, 11, 26.123400, 85.378500),
            (24, 'Doctor', 'Dr. Manish Kumar', 'Juran Chapra Main Road, Muzaffarpur', '9934011204', 'Nephrologist & Diabetologist', '-', 1, 12, 26.122100, 85.380100),
            (25, 'Doctor', 'Dr. Zeeshan Ahmed Mumtaz', 'Brahmpura, Muzaffarpur', '9570996625', 'Cardiologist (MD, DM)', '-', 2, 16, 26.131500, 85.374200),
            (26, 'Doctor', 'Dr. Sadhna Sinha', 'Collectorate Road, Muzaffarpur', '9431011206', 'Gynecologist & Infertility Specialist', '-', 3, 14, 26.124800, 85.382900),
            (27, 'Doctor', 'Dr. Ashu Rani', 'Umanagar, Muzaffarpur', '9835411207', 'General Physician (MBBS)', '-', 4, 13, 26.118100, 85.394500),
            (28, 'Doctor', 'Dr. Manisha Bhave', 'Brahmpura, Muzaffarpur', '9570996640', 'Obstetrics & Gynaecology (DGO)', '-', 2, 16, 26.131900, 85.374800),
            (29, 'Doctor', 'Dr. Sonali Shree', 'Brahmpura, Muzaffarpur', '9123411209', 'Obstetrics & Gynaecology (MD)', '-', 5, 17, 26.131200, 85.373900),
            (30, 'Doctor', 'Dr. Rashi Sinha', 'Mithanpura, Muzaffarpur', '9835611210', 'Gynaecologist (MS, DNB)', '-', 7, 13, 26.119500, 85.391200),
            (31, 'Doctor', 'Dr. Rakesh Ranjan', 'Mehsaul Chowk, Sitamarhi', '9431411211', 'General Physician (MD)', '-', 8, 18, 26.593400, 85.490200),
            (32, 'Doctor', 'Dr. Sneha Kumari', 'Dumra Road, Sitamarhi', '9835711212', 'Gynaecologist (MS)', '-', 8, 18, 26.578900, 85.502100),
            (33, 'Doctor', 'Dr. Arvind Prasad', 'NH-28 Bazar, Motipur', '9934511213', 'General Physician (MBBS, MD)', '-', 9, 19, 26.259100, 85.176400),
            (34, 'Doctor', 'Dr. Kavita Sharma', 'Jaitpur Road, Saraiya', '9123811214', 'Obstetrics & Gynaecology', '-', 10, 20, 26.054200, 85.128900);

          INSERT INTO dcr_logs (mr_name, party_name, visit_date, visit_time, latitude, longitude, distance_meters, gps_accuracy, detailed_products, samples_given, remarks) VALUES 
            ('Amit Kumar', 'Dr. Nishindra Kinjalk', '2026-12-13', '10:30 AM', 26.122820, 85.379220, 2.98, '7m', 'Rabansh-DSR Capsules, Lakzex Syrup', 'Rabansh-DSR (5 Strips)', 'Assured regular Rx for GERD patients'),
            ('Rahul Singh', 'Dr. Kavita Sharma', '2026-12-13', '12:40 PM', 26.054225, 85.128920, 3.41, '8m', 'Sonavit-L Syrup, Sonavit-S Syrup', 'Sonavit-L Syrup (3 Bottles)', 'Saraiya Ex-HQ visit: Prescribing Sonavit-L');

          INSERT INTO tour_plans (staff_name, role, plan_month, tour_date, station_type, transport_mode, route_area, planned_doctors, status) VALUES 
            ('Amit Kumar', 'MR', '2026-12', '2026-12-16', 'HQ', 'Bike', 'Juran Chapra - Brahmpura (Muzaffarpur)', 'Dr. Nishindra Kinjalk, Dr. Zeeshan Ahmed Mumtaz', 'Approved'),
            ('Deepak Thakur', 'MR', '2026-12', '2026-12-18', 'Ex-HQ', 'Bus', 'Kanti - Motipur NH-28 Route', 'Dr. Arvind Prasad, Motipur Drug House', 'Pending');

          INSERT INTO attendance (staff_name, role, att_date, punch_in, punch_out, gps_coords, status) VALUES 
            ('Amit Kumar', 'MR', '2026-12-15', '09:35 AM', '', '26.1228, 85.3792', 'Present (On Field)');

          INSERT INTO leaves (staff_name, role, leave_type, from_date, to_date, reason, status) VALUES 
            ('Amit Kumar', 'MR', 'CL (Casual Leave)', '2026-12-22', '2026-12-23', 'Attending family wedding in Patna', 'Pending');
        `);

        const inv1Items = JSON.stringify([
          { product_id: 1, name: 'Rabansh-DSR Capsules', batch_no: 'RBD-101', expiry_date: '2027-09-30', hsn_code: '3004', qty: 100, free_qty: 10, rate: 102, gst_percent: 12, taxable: 10200, gst_amt: 1224, total: 11424 }
        ]);
        db.exec(`
          INSERT INTO invoices (invoice_no, party_name, order_date, sub_total, gst_total, grand_total, items_json) VALUES 
            ('INV-261201', 'National Pharma', '2026-12-10', 10200.00, 1224.00, 11424.00, '${inv1Items}');
          INSERT INTO payments (party_name, amount, mode, payment_date, ref_no) VALUES 
            ('National Pharma', 10000.00, 'NEFT/RTGS', '2026-12-11', 'SBIN2634598120');
        `);
        saveDB();
      } else {
        // Backfill dummy DOB, DOJ, Mobile, Aadhaar, PAN for existing users if empty
        for (const [uname, dob, doj, mobile, aadhar, pan] of DEMO_KYC_DATA) {
          db.run(
            `UPDATE users SET
               dob = CASE WHEN dob IS NULL OR dob = '' THEN ? ELSE dob END,
               doj = CASE WHEN doj IS NULL OR doj = '' THEN ? ELSE doj END,
               mobile = CASE WHEN mobile IS NULL OR mobile = '' THEN ? ELSE mobile END,
               aadhar_no = CASE WHEN aadhar_no IS NULL OR aadhar_no = '' THEN ? ELSE aadhar_no END,
               pan_no = CASE WHEN pan_no IS NULL OR pan_no = '' THEN ? ELSE pan_no END
             WHERE username = ?`,
            [dob, doj, mobile, aadhar, pan, uname]
          );
        }
        saveDB();
      }
    })();
  }
  await dbReadyPromise;
}

// Ensure DB is initialized before handling any API request (essential for Vercel Serverless)
app.use('/api', async (req, res, next) => {
  try {
    await initDatabase();
    next();
  } catch (err) {
    res.status(500).json({ error: 'Database initialization failed: ' + err.message });
  }
});

// --- CLEAR DEMO DATA ---
app.post('/api/admin/clear-demo', (req, res) => {
  db.exec(`
    DELETE FROM users WHERE username != 'admin';
    DELETE FROM products;
    DELETE FROM edetail_slides;
    DELETE FROM parties;
    DELETE FROM dcr_logs;
    DELETE FROM tour_plans;
    DELETE FROM attendance;
    DELETE FROM leaves;
    DELETE FROM invoices;
    DELETE FROM payments;
  `);
  saveDB();
  res.json({ success: true });
});

// --- AUTH & HIERARCHY ---
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = queryGet(
    "SELECT id, username, full_name, gender, role, reports_to, territory, dob, doj, mobile, aadhar_no, pan_no FROM users WHERE username = ? AND password = ?",
    [username, password]
  );
  if (!user) return res.status(401).json({ error: "Invalid Username or Password" });
  res.json(user);
});

app.get('/api/users', (req, res) => {
  res.json(
    queryAll("SELECT id, username, full_name, gender, role, reports_to, territory, dob, doj, mobile, aadhar_no, pan_no FROM users ORDER BY id ASC")
  );
});

app.post('/api/users', (req, res) => {
  const { username, password, full_name, gender, role, reports_to, territory, dob, doj, mobile, aadhar_no, pan_no } = req.body;
  try {
    runSql(
      `INSERT INTO users (username, password, full_name, gender, role, reports_to, territory, dob, doj, mobile, aadhar_no, pan_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [username, password, full_name, gender || 'Male', role, reports_to || '-', territory, dob || '', doj || '', mobile || '', aadhar_no || '', (pan_no || '').toUpperCase()]
    );
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: "Username already exists!" });
  }
});

app.put('/api/users/:id', (req, res) => {
  const { full_name, gender, role, reports_to, territory, password, dob, doj, mobile, aadhar_no, pan_no } = req.body;
  const panUpper = (pan_no || '').toUpperCase();
  if (password && password.trim()) {
    runSql(
      "UPDATE users SET full_name = ?, gender = ?, role = ?, reports_to = ?, territory = ?, dob = ?, doj = ?, mobile = ?, aadhar_no = ?, pan_no = ?, password = ? WHERE id = ?",
      [full_name, gender, role, reports_to, territory, dob || '', doj || '', mobile || '', aadhar_no || '', panUpper, password.trim(), Number(req.params.id)]
    );
  } else {
    runSql(
      "UPDATE users SET full_name = ?, gender = ?, role = ?, reports_to = ?, territory = ?, dob = ?, doj = ?, mobile = ?, aadhar_no = ?, pan_no = ? WHERE id = ?",
      [full_name, gender, role, reports_to, territory, dob || '', doj || '', mobile || '', aadhar_no || '', panUpper, Number(req.params.id)]
    );
  }
  res.json({ success: true });
});

app.put('/api/users/:id/senior', (req, res) => {
  const { reports_to } = req.body;
  runSql("UPDATE users SET reports_to = ? WHERE id = ?", [reports_to, Number(req.params.id)]);
  res.json({ success: true });
});

app.delete('/api/users/:id', (req, res) => {
  const target = queryGet("SELECT username FROM users WHERE id = ?", [Number(req.params.id)]);
  if (target && target.username === 'admin') {
    return res.status(400).json({ error: "Primary Admin account cannot be deleted." });
  }
  runSql("DELETE FROM users WHERE id = ?", [Number(req.params.id)]);
  res.json({ success: true });
});

// --- DASHBOARD ---
app.get('/api/dashboard', (req, res) => {
  const prod = queryGet("SELECT COUNT(*) as totalProducts, SUM(stock_qty) as totalStock FROM products") || {};
  const party = queryGet("SELECT COUNT(*) as totalParties FROM parties") || {};
  const ord = queryGet("SELECT SUM(grand_total) as totalSales, COUNT(*) as totalInvoices FROM invoices") || {};
  const pay = queryGet("SELECT SUM(amount) as totalCollected FROM payments") || {};
  const dcr = queryGet("SELECT COUNT(*) as totalVisits FROM dcr_logs") || {};
  const tp = queryGet("SELECT COUNT(*) as pendingTP FROM tour_plans WHERE status = 'Pending'") || {};
  const lv = queryGet("SELECT COUNT(*) as pendingLeaves FROM leaves WHERE status = 'Pending'") || {};

  const totalSales = ord.totalSales || 0;
  const totalCollected = pay.totalCollected || 0;

  res.json({
    totalProducts: prod.totalProducts || 0,
    totalStock: prod.totalStock || 0,
    totalParties: party.totalParties || 0,
    totalInvoices: ord.totalInvoices || 0,
    totalVisits: dcr.totalVisits || 0,
    pendingTP: tp.pendingTP || 0,
    pendingLeaves: lv.pendingLeaves || 0,
    totalSales,
    totalCollected,
    totalPending: +(totalSales - totalCollected).toFixed(2)
  });
});

// --- PRODUCTS ---
app.get('/api/products', (req, res) => {
  res.json(queryAll("SELECT * FROM products ORDER BY id ASC"));
});

app.post('/api/products', (req, res) => {
  const { name, salt, hsn_code, batch_no, expiry_date, mrp, ptr, gst_percent, stock_qty } = req.body;
  runSql(
    `INSERT INTO products (name, salt, hsn_code, batch_no, expiry_date, mrp, ptr, gst_percent, stock_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, salt, hsn_code || '3004', batch_no, expiry_date, Number(mrp), Number(ptr), Number(gst_percent), Number(stock_qty)]
  );
  res.json({ success: true });
});

app.put('/api/products/:id', (req, res) => {
  const { name, salt, hsn_code, batch_no, expiry_date, mrp, ptr, gst_percent, stock_qty } = req.body;
  runSql(
    `UPDATE products SET name = ?, salt = ?, hsn_code = ?, batch_no = ?, expiry_date = ?, mrp = ?, ptr = ?, gst_percent = ?, stock_qty = ? WHERE id = ?`,
    [name, salt, hsn_code || '3004', batch_no, expiry_date, Number(mrp), Number(ptr), Number(gst_percent), Number(stock_qty), Number(req.params.id)]
  );
  res.json({ success: true });
});

app.put('/api/products/:id/add-stock', (req, res) => {
  const addQty = Number(req.body.add_qty || 0);
  if (addQty <= 0) return res.status(400).json({ error: "Enter valid positive stock quantity." });
  runSql("UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?", [addQty, Number(req.params.id)]);
  res.json({ success: true });
});

app.delete('/api/products/:id', (req, res) => {
  runSql("DELETE FROM products WHERE id = ?", [Number(req.params.id)]);
  runSql("DELETE FROM edetail_slides WHERE product_id = ?", [Number(req.params.id)]);
  res.json({ success: true });
});

// --- CUSTOM E-DETAILING SLIDES ---
app.get('/api/edetail-slides', (req, res) => {
  res.json(queryAll("SELECT * FROM edetail_slides ORDER BY id ASC"));
});

app.post('/api/edetail-slides', (req, res) => {
  const { product_id, title, image_data } = req.body;
  if (!product_id || !image_data) {
    return res.status(400).json({ error: "Product and slide image are required." });
  }
  runSql(
    "INSERT INTO edetail_slides (product_id, title, image_data) VALUES (?, ?, ?)",
    [Number(product_id), title || 'Visual Aid Slide', image_data]
  );
  res.json({ success: true });
});

app.delete('/api/edetail-slides/:id', (req, res) => {
  runSql("DELETE FROM edetail_slides WHERE id = ?", [Number(req.params.id)]);
  res.json({ success: true });
});

// --- PARTIES ---
app.get('/api/parties', (req, res) => {
  res.json(queryAll("SELECT * FROM parties ORDER BY id ASC"));
});

app.post('/api/parties', (req, res) => {
  const { type, name, area, contact, specialty_or_gst, dl_no, mapped_chemist_id, mapped_stockist_id, latitude, longitude } = req.body;
  if (!latitude || !longitude) {
    return res.status(400).json({ error: "Doctor/Chemist ki GPS location tag karna zaroori hai!" });
  }
  runSql(
    `INSERT INTO parties (type, name, area, contact, specialty_or_gst, dl_no, mapped_chemist_id, mapped_stockist_id, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      type,
      name,
      area,
      contact,
      specialty_or_gst,
      dl_no || '-',
      mapped_chemist_id ? Number(mapped_chemist_id) : null,
      mapped_stockist_id ? Number(mapped_stockist_id) : null,
      Number(latitude),
      Number(longitude)
    ]
  );
  res.json({ success: true });
});

app.put('/api/parties/:id', (req, res) => {
  const { type, name, area, contact, specialty_or_gst, dl_no, mapped_chemist_id, latitude, longitude } = req.body;
  runSql(
    `UPDATE parties SET type = ?, name = ?, area = ?, contact = ?, specialty_or_gst = ?, dl_no = ?, mapped_chemist_id = ?, latitude = ?, longitude = ? WHERE id = ?`,
    [
      type,
      name,
      area,
      contact,
      specialty_or_gst,
      dl_no || '-',
      mapped_chemist_id ? Number(mapped_chemist_id) : null,
      Number(latitude),
      Number(longitude),
      Number(req.params.id)
    ]
  );
  res.json({ success: true });
});

app.put('/api/parties/:id/geotag', (req, res) => {
  const { latitude, longitude } = req.body;
  if (!latitude || !longitude) return res.status(400).json({ error: "Valid GPS coordinates required." });
  runSql("UPDATE parties SET latitude = ?, longitude = ? WHERE id = ?", [Number(latitude), Number(longitude), Number(req.params.id)]);
  res.json({ success: true });
});

app.delete('/api/parties/:id', (req, res) => {
  const partyId = Number(req.params.id);
  runSql("UPDATE parties SET mapped_chemist_id = NULL WHERE mapped_chemist_id = ?", [partyId]);
  runSql("UPDATE parties SET mapped_stockist_id = NULL WHERE mapped_stockist_id = ?", [partyId]);
  runSql("DELETE FROM parties WHERE id = ?", [partyId]);
  res.json({ success: true });
});

// --- 10M GEOFENCE MR DCR ---
app.get('/api/dcr', (req, res) => {
  const { role, mr_name } = req.query;
  if (role === 'MR' && mr_name) {
    return res.json(queryAll("SELECT * FROM dcr_logs WHERE mr_name = ? ORDER BY id DESC", [mr_name]));
  }
  res.json(queryAll("SELECT * FROM dcr_logs ORDER BY id DESC"));
});

app.post('/api/dcr', (req, res) => {
  const { mr_name, party_id, visit_date, latitude, longitude, gps_accuracy, detailed_products, samples_given, remarks } = req.body;
  if (!latitude || !longitude) {
    return res.status(400).json({ error: "GPS Location unavailable! Bina live GPS ke reporting blocked hai." });
  }
  const party = queryGet("SELECT * FROM parties WHERE id = ?", [Number(party_id)]);
  if (!party) return res.status(404).json({ error: "Selected Doctor/Chemist not found." });
  if (!party.latitude || !party.longitude) {
    return res.status(400).json({ error: `Is party (${party.name}) ki clinic location abhi geo-tag nahi hai.` });
  }

  const distance = getDistanceInMeters(Number(latitude), Number(longitude), Number(party.latitude), Number(party.longitude));
  if (distance > GEOFENCE_RADIUS_METERS) {
    return res.status(403).json({
      error: `⛔ Geo-Fence Rejected! Aap "${party.name}" ki tagged location se ${distance} meter door hain. Sirf ${GEOFENCE_RADIUS_METERS} meter ke andar hi reporting allowed hai.`
    });
  }

  const visitTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  runSql(
    `INSERT INTO dcr_logs (mr_name, party_name, visit_date, visit_time, latitude, longitude, distance_meters, gps_accuracy, detailed_products, samples_given, remarks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [mr_name, party.name, visit_date, visitTime, Number(latitude), Number(longitude), distance, gps_accuracy || 'N/A', detailed_products || '-', samples_given, remarks]
  );
  res.json({ success: true, distance });
});

app.delete('/api/dcr/:id', (req, res) => {
  runSql("DELETE FROM dcr_logs WHERE id = ?", [Number(req.params.id)]);
  res.json({ success: true });
});

// --- MONTHLY TOUR PLAN ---
app.get('/api/tour-plans', (req, res) => {
  const { role, staff_name } = req.query;
  if (role === 'MR' && staff_name) {
    return res.json(queryAll("SELECT * FROM tour_plans WHERE staff_name = ? ORDER BY tour_date ASC", [staff_name]));
  }
  res.json(queryAll("SELECT * FROM tour_plans ORDER BY tour_date ASC"));
});

app.post('/api/tour-plans', (req, res) => {
  const { staff_name, role, plan_month, tour_date, station_type, transport_mode, route_area, planned_doctors } = req.body;
  runSql(
    `INSERT INTO tour_plans (staff_name, role, plan_month, tour_date, station_type, transport_mode, route_area, planned_doctors, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
    [staff_name, role, plan_month, tour_date, station_type, transport_mode || 'Bike', route_area, planned_doctors]
  );
  res.json({ success: true });
});

app.put('/api/tour-plans/:id/status', (req, res) => {
  const { status } = req.body;
  runSql("UPDATE tour_plans SET status = ? WHERE id = ?", [status, Number(req.params.id)]);
  res.json({ success: true });
});

app.delete('/api/tour-plans/:id', (req, res) => {
  runSql("DELETE FROM tour_plans WHERE id = ?", [Number(req.params.id)]);
  res.json({ success: true });
});

// --- ATTENDANCE & LEAVES ---
app.get('/api/attendance', (req, res) => {
  const { role, staff_name } = req.query;
  if (role === 'MR' && staff_name) {
    return res.json(queryAll("SELECT * FROM attendance WHERE staff_name = ? ORDER BY id DESC", [staff_name]));
  }
  res.json(queryAll("SELECT * FROM attendance ORDER BY id DESC"));
});

app.post('/api/attendance/punch-in', (req, res) => {
  const { staff_name, role, att_date, gps_coords } = req.body;
  const existing = queryGet("SELECT * FROM attendance WHERE staff_name = ? AND att_date = ?", [staff_name, att_date]);
  if (existing) return res.status(400).json({ error: "Aaj ka Punch-In pehle hi mark ho chuka hai!" });

  const punchIn = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  runSql(
    `INSERT INTO attendance (staff_name, role, att_date, punch_in, punch_out, gps_coords, status) VALUES (?, ?, ?, ?, '', ?, 'Present (On Field)')`,
    [staff_name, role, att_date, punchIn, gps_coords || 'GPS Locked']
  );
  res.json({ success: true });
});

app.put('/api/attendance/:id/punch-out', (req, res) => {
  const punchOut = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  runSql("UPDATE attendance SET punch_out = ?, status = 'Present' WHERE id = ?", [punchOut, Number(req.params.id)]);
  res.json({ success: true });
});

app.get('/api/leaves', (req, res) => {
  const { role, staff_name } = req.query;
  if (role === 'MR' && staff_name) {
    return res.json(queryAll("SELECT * FROM leaves WHERE staff_name = ? ORDER BY id DESC", [staff_name]));
  }
  res.json(queryAll("SELECT * FROM leaves ORDER BY id DESC"));
});

app.post('/api/leaves', (req, res) => {
  const { staff_name, role, leave_type, from_date, to_date, reason } = req.body;
  runSql(
    `INSERT INTO leaves (staff_name, role, leave_type, from_date, to_date, reason, status) VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
    [staff_name, role, leave_type, from_date, to_date, reason]
  );
  res.json({ success: true });
});

app.put('/api/leaves/:id/status', (req, res) => {
  const { status } = req.body;
  runSql("UPDATE leaves SET status = ? WHERE id = ?", [status, Number(req.params.id)]);
  res.json({ success: true });
});

// --- INVOICES ---
app.get('/api/invoices', (req, res) => {
  res.json(queryAll("SELECT * FROM invoices ORDER BY id DESC"));
});

app.post('/api/invoices', (req, res) => {
  const { party_name, order_date, items } = req.body;
  if (!items || !items.length) return res.status(400).json({ error: "Add at least one medicine to the bill." });

  let subTotal = 0;
  let gstTotal = 0;
  const processedItems = [];

  for (const item of items) {
    const prod = queryGet("SELECT * FROM products WHERE id = ?", [Number(item.product_id)]);
    const billedQty = Number(item.qty);
    const freeQty = Number(item.free_qty || 0);
    const totalDeduct = billedQty + freeQty;

    if (!prod) return res.status(404).json({ error: `Product not found` });
    if (billedQty <= 0 || totalDeduct > prod.stock_qty) {
      return res.status(400).json({
        error: `⛔ Insufficient Stock for ${prod.name}! Available Stock: ${prod.stock_qty} units, Requested: ${totalDeduct} units.`
      });
    }

    const taxable = +(prod.ptr * billedQty).toFixed(2);
    const gstAmt = +((taxable * prod.gst_percent) / 100).toFixed(2);
    const lineTotal = +(taxable + gstAmt).toFixed(2);

    subTotal += taxable;
    gstTotal += gstAmt;

    processedItems.push({
      product_id: prod.id,
      name: prod.name,
      batch_no: prod.batch_no,
      expiry_date: prod.expiry_date,
      hsn_code: prod.hsn_code || '3004',
      qty: billedQty,
      free_qty: freeQty,
      rate: prod.ptr,
      gst_percent: prod.gst_percent,
      taxable,
      gst_amt: gstAmt,
      total: lineTotal
    });
  }

  for (const pItem of processedItems) {
    runSql("UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?", [pItem.qty + pItem.free_qty, pItem.product_id]);
  }

  const grandTotal = +(subTotal + gstTotal).toFixed(2);
  const invoiceNo = 'INV-' + Date.now().toString().slice(-6);

  runSql(
    `INSERT INTO invoices (invoice_no, party_name, order_date, sub_total, gst_total, grand_total, items_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [invoiceNo, party_name, order_date, +subTotal.toFixed(2), +gstTotal.toFixed(2), grandTotal, JSON.stringify(processedItems)]
  );

  res.json({ invoice_no: invoiceNo, grand_total: grandTotal });
});

app.delete('/api/invoices/:id', (req, res) => {
  const inv = queryGet("SELECT * FROM invoices WHERE id = ?", [Number(req.params.id)]);
  if (inv) {
    const items = JSON.parse(inv.items_json || '[]');
    for (const item of items) {
      runSql("UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?", [item.qty + (item.free_qty || 0), item.product_id]);
    }
    runSql("DELETE FROM invoices WHERE id = ?", [Number(req.params.id)]);
  }
  res.json({ success: true });
});

// --- PAYMENTS & LEDGER ---
app.get('/api/payments', (req, res) => {
  res.json(queryAll("SELECT * FROM payments ORDER BY id DESC"));
});

app.post('/api/payments', (req, res) => {
  const { party_name, amount, mode, payment_date, ref_no } = req.body;
  runSql(
    `INSERT INTO payments (party_name, amount, mode, payment_date, ref_no) VALUES (?, ?, ?, ?, ?)`,
    [party_name, Number(amount), mode, payment_date, ref_no]
  );
  res.json({ success: true });
});

app.delete('/api/payments/:id', (req, res) => {
  runSql("DELETE FROM payments WHERE id = ?", [Number(req.params.id)]);
  res.json({ success: true });
});

app.get('/api/ledger', (req, res) => {
  const parties = queryAll("SELECT * FROM parties WHERE type != 'Doctor'");
  const ledger = parties.map(pt => {
    const billedRow = queryGet("SELECT SUM(grand_total) as billed FROM invoices WHERE party_name = ?", [pt.name]) || {};
    const paidRow = queryGet("SELECT SUM(amount) as paid FROM payments WHERE party_name = ?", [pt.name]) || {};
    const billed = billedRow.billed || 0;
    const paid = paidRow.paid || 0;
    return {
      name: pt.name,
      type: pt.type,
      area: pt.area,
      billed: +billed.toFixed(2),
      paid: +paid.toFixed(2),
      balance: +(billed - paid).toFixed(2)
    };
  });
  res.json(ledger);
});

// Start locally (0.0.0.0 allows testing from mobile phone on same Wi-Fi)
if (require.main === module) {
  initDatabase().then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`PharmaSync CRM Server running at http://localhost:${PORT}`);
    });
  });
}

module.exports = app;