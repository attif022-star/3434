const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

// Implemented Libraries
const { PDFDocument } = require('pdf-lib');
const sharp = require('sharp');
const AdmZip = require('adm-zip');
const docxConverter = require('docx-pdf');

// Placeholder for xlsx to pdf as it requires a multi-step process or paid APIs in Node usually, 
// we will use a basic HTML conversion or a library if it exists compactly. 
// For now we'll stub it and notify the user about constraints if needed.

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.static(path.join(__dirname, '')));

// Configure Multer for File Uploads
const uploadDir = path.join(__dirname, 'uploads');
const outputDir = path.join(__dirname, 'outputs');

if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ storage: storage });

// Cleanup Helper function
const cleanupFiles = (files) => {
    setTimeout(() => {
        files.forEach(file => {
            if (fs.existsSync(file)) {
                fs.unlinkSync(file);
            }
        });
    }, 1 * 60 * 1000); // Clean up after 1 minute
};


// 1. Merge PDF API
app.post('/api/merge-pdf', upload.array('files', 10), async (req, res) => {
    try {
        if (!req.files || req.files.length < 2) {
            return res.status(400).send('Please upload at least 2 PDF files to merge.');
        }

        const mergedPdf = await PDFDocument.create();

        for (const file of req.files) {
            const pdfBytes = fs.readFileSync(file.path);
            const pdf = await PDFDocument.load(pdfBytes);
            const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
            copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedPdfBytes = await mergedPdf.save();
        const outputPath = path.join(outputDir, `merged-${Date.now()}.pdf`);
        fs.writeFileSync(outputPath, mergedPdfBytes);

        // Send to client
        res.download(outputPath, 'merged.pdf', () => {
            cleanupFiles([...req.files.map(f => f.path), outputPath]);
        });

    } catch (error) {
        console.error(error);
        res.status(500).send('Error merging PDFs.');
    }
});

// 2. Image Converter API
app.post('/api/image-convert', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).send('No file uploaded.');
        
        const format = req.body.format || 'png'; // target format from body: png, webp, jpg, etc.
        const outputPath = path.join(outputDir, `converted-${Date.now()}.${format}`);

        await sharp(req.file.path)
            .toFormat(format)
            .toFile(outputPath);

        res.download(outputPath, `converted.${format}`, () => {
             cleanupFiles([req.file.path, outputPath]);
        });

    } catch (error) {
        console.error(error);
        res.status(500).send('Error converting image.');
    }
});

// 3. Protect PDF
app.post('/api/protect-pdf', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).send('No file uploaded.');
        
        const password = req.body.password;
        if (!password) return res.status(400).send('Password is required.');

        const pdfBytes = fs.readFileSync(req.file.path);
        const pdfDoc = await PDFDocument.load(pdfBytes);
        
        pdfDoc.encrypt({
            userPassword: password,
            ownerPassword: password,
            permissions: {
                printing: 'highResolution',
                modifying: false,
                copying: false,
            },
        });

        const encryptedPdfBytes = await pdfDoc.save();
        const outputPath = path.join(outputDir, `protected-${Date.now()}.pdf`);
        fs.writeFileSync(outputPath, encryptedPdfBytes);

        res.download(outputPath, 'protected.pdf', () => {
            cleanupFiles([req.file.path, outputPath]);
        });

    } catch (error) {
        console.error(error);
        res.status(500).send('Error protecting PDF.');
    }
});


// 4. Extract ZIP API
app.post('/api/extract-zip', upload.single('file'), (req, res) => {
    try {
        if (!req.file) return res.status(400).send('No file uploaded.');

        const zip = new AdmZip(req.file.path);
        const extractPath = path.join(outputDir, `extracted-${Date.now()}`);
        fs.mkdirSync(extractPath);
        
        zip.extractAllTo(extractPath, true);

        // Normally we would list extracted files or serve them as another zip for the user to download
        // For simplicity, let's just create a new zip with the files individually directly or similar.
        // Actually since a browser can't download a folder directly without zipping, the extract zip tool 
        // usually returns the list of files to download individually. We will return JSON with file stats for now.
        
        const zipEntries = zip.getEntries();
        const extractedFiles = zipEntries.map(entry => entry.entryName);
        
        res.json({ message: 'Files extracted successfully on server. Ready for processing.', files: extractedFiles });
        
        // Cleanup after delay
        cleanupFiles([req.file.path]);

    } catch (error) {
         console.error(error);
         res.status(500).send('Error extracting ZIP.');
    }
});

// 5. Word to PDF API
app.post('/api/word-to-pdf', upload.single('file'), (req, res) => {
    try {
        if (!req.file) return res.status(400).send('No file uploaded.');
        if (path.extname(req.file.originalname) !== '.docx' && path.extname(req.file.originalname) !== '.doc') {
             return res.status(400).send('Please upload a valid Word document.');
        }

        const outputPath = path.join(outputDir, `converted-${Date.now()}.pdf`);

        // docx-pdf requires paths.
        docxConverter(req.file.path, outputPath, function(err, result) {
            if(err) {
              console.log(err);
              return res.status(500).send('Error converting word document to PDF.');
            }
            
            res.download(outputPath, 'converted.pdf', () => {
                cleanupFiles([req.file.path, outputPath]);
            });
        });

    } catch (error) {
        console.error(error);
        res.status(500).send('Server Error converting Word document.');
    }
});


// START SERVER
app.listen(PORT, () => {
    console.log(`Easy Files Converter backend running on http://localhost:${PORT}`);
});
