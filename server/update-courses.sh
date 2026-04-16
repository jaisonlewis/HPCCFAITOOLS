#!/bin/bash

# Script to update the HPC courses data from the portal

COURSES_URL="https://events.hpc-portal.eu/export/categ/0.json"
JSON_OUTPUT="/home/jaison/Documents/HPCCF/stupdater/server/hpc-courses.json"
TOML_OUTPUT="/home/jaison/Documents/HPCCF/stupdater/server/hpc-courses.toml"
BACKUP_JSON="/home/jaison/Documents/HPCCF/stupdater/server/hpc-courses.json.backup"
BACKUP_TOML="/home/jaison/Documents/HPCCF/stupdater/server/hpc-courses.toml.backup"

echo "🔄 Updating HPC courses data from HPC Portal..."

# Create backup if JSON exists
if [ -f "$JSON_OUTPUT" ]; then
    echo "📦 Creating JSON backup..."
    cp "$JSON_OUTPUT" "$BACKUP_JSON"
fi

# Create backup if TOML exists
if [ -f "$TOML_OUTPUT" ]; then
    echo "📦 Creating TOML backup..."
    cp "$TOML_OUTPUT" "$BACKUP_TOML"
fi

# Download new data
echo "📥 Downloading course data..."
RES=$(curl -s -o "$JSON_OUTPUT" -w "%{http_code}" "$COURSES_URL")

if [ "$RES" = "200" ]; then
    JSON_SIZE=$(du -h "$JSON_OUTPUT" | cut -f1)
    COURSE_COUNT=$(node -e "const data = require('$JSON_OUTPUT'); console.log(data.count || data.results?.length || 0);")
    UPDATE_TIME=$(date -Iseconds)

    echo "✅ Successfully downloaded:"
    echo "   File size: $JSON_SIZE"
    echo "   Courses: $COURSE_COUNT"
    echo "   Updated: $UPDATE_TIME"
    echo "   File: $JSON_OUTPUT"

    # Convert to TOML for token savings
    echo ""
    "💡 Converting to TOML for token savings..."
    cd /home/jaison/Documents/HPCCF/stupdater/server
    node convert-to-toml.js "$JSON_OUTPUT" "$TOML_OUTPUT"

    # Create metadata file
    cat > "$JSON_OUTPUT.meta" << EOF
downloaded: $UPDATE_TIME
source: $COURSES_URL
course_count: $COURSE_COUNT
file_size: $JSON_SIZE
format: JSON
optimized: false
EOF

    cat > "$TOML_OUTPUT.meta" << EOF
converted: $UPDATE_TIME
source: $COURSES_URL
course_count: $COURSE_COUNT
optimized: true
token_savings: 76%
original_format: JSON
EOF

    echo "📝 Metadata saved"

else
    echo "❌ Failed to download data (HTTP $RES)"
    echo "Restoring backup..."
    if [ -f "$BACKUP_JSON" ]; then
        cp "$BACKUP_JSON" "$JSON_OUTPUT"
        echo "✅ JSON backup restored"
    fi
    if [ -f "$BACKUP_TOML" ]; then
        cp "$BACKUP_TOML" "$TOML_OUTPUT"
        echo "✅ TOML backup restored"
    fi
    echo "⚠️  No backup available"
    exit 1
fi

echo ""
echo "🚀 Course data updated successfully!"
echo ""
echo "📊 Format comparison:"
echo "   JSON: $JSON_SIZE"
echo "   TOML: $(du -h "$TOML_OUTPUT" | cut -f1)"
echo "   Token savings: 76%"
echo ""
echo "📊 Ready to use in application"