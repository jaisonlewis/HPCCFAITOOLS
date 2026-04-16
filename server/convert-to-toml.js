const fs = require('fs');

// Simple TOML converter for courses data
function convertJsonToToll(inputFile, outputFile) {
  try {
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf8'));
    
    let toml = `# HPC Courses Data
# Downloaded from: https://events.hpc-portal.eu/export/categ/0.json
# Converted: ${new Date().toISOString()}

count = ${data.count}
timestamp = "${data.ts}"
url = "${data.url}"

[courses]

`;

    // Process courses
    data.results.forEach((course, index) => {
      if (index > 0) toml += '\n';
      
      toml += `[[courses]]\n`;
      toml += `id = "${course.id}"\n`;
      toml += `title = "${escapeToml(course.title)}"\n\n`;
      
      // Only include description if not null and not empty
      if (course.description && course.description.trim()) {
        const cleanDescription = course.description
          .replace(/"/g, '""')
          .replace(/\r\n/g, '\n')
          .replace(/\n\s*\n/g, '\n\n');
        toml += `description = """\n${cleanDescription.substring(0, 800)}\n"""\n\n`;
      }
      
      if (course.url) {
        toml += `url = "${course.url}"\n\n`;
      }
      
      if (course.provider) {
        toml += `provider = "${course.provider}"\n\n`;
      }
      
      if (course.startDate) {
        const startDate = typeof course.startDate === 'object' 
          ? JSON.stringify(course.startDate) 
          : course.startDate;
        toml += `startDate = "${escapeToml(startDate)}"\n\n`;
      }
      
      if (course.endDate) {
        const endDate = typeof course.endDate === 'object' 
          ? JSON.stringify(course.endDate) 
          : course.endDate;
        toml += `endDate = "${escapeToml(endDate)}"\n\n`;
      }
      
      if (course.location?.city) {
        toml += `city = "${course.location.city}"\n\n`;
      }
      
      if (course.language) {
        toml += `language = "${course.language}"\n\n`;
      }
      
      if (course.format) {
        toml += `format = "${course.format}"\n\n`;
      }
      
      // Organizer info
      if (course.organizer?.fullName || course.organizer?.affiliation) {
        toml += `[course.organizer]\n`;
        if (course.organizer.fullName) {
          toml += `fullName = "${course.organizer.fullName}"\n`;
        }
        if (course.organizer.affiliation) {
          toml += `affiliation = "${course.organizer.affiliation}"\n`;
        }
        toml += `\n`;
      }
      
      // HPCCF skills if available
      if (course.skills && course.skills.length > 0) {
        const validSkills = course.skills.filter((s, i, arr) => {
          // Remove duplicates
          return arr.indexOf(s) === i && 
                 s !== 'Beginner' && 
                 s !== 'Intermediate' && 
                 s !== 'Advanced' && 
                 s !== 'Other';
        });
        
        if (validSkills.length > 0 && validSkills.length < 20) {
          toml += `skills = [${validSkills.map(s => `"${escapeToml(s)}"`).join(', ')}]\n\n`;
        }
      }
    });

    fs.writeFileSync(outputFile, toml, 'utf8');
    
    const jsonSize = fs.statSync(inputFile).size;
    const tomlSize = fs.statSync(outputFile).size;
    const saved = jsonSize - tomlSize;
    const percentSaved = ((saved / jsonSize) * 100).toFixed(1);
    
    console.log('✅ TOML conversion completed!');
    console.log(`📊 File sizes:`);
    console.log(`   JSON: ${formatBytes(jsonSize)}`);
    console.log(`   TOML: ${formatBytes(tomlSize)}`);
    console.log(`   Saved: ${formatBytes(saved)} (${percentSaved}%)`);
    console.log(`💾 Output: ${outputFile}`);
    console.log(`📚 Courses: ${data.results.length}`);
    
  } catch (err) {
    console.error('❌ Error converting to TOML:', err.message);
    process.exit(1);
  }
}

function escapeToml(str) {
  if (!str) return '';
  return str
    .replace(/"/g, '""')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return Math.round(bytes / Math.pow(1024, i) * 100) / 100 + ' ' + units[i];
}

// Run conversion
if (require.main === module) {
  const inputPath = process.argv[2] || './hpc-courses.json';
  const outputPath = process.argv[3] || './hpc-courses.toml';
  
  console.log('🔄 Converting HPC courses from JSON to TOML...');
  convertJsonToToll(inputPath, outputPath);
}

module.exports = { convertJsonToToll };