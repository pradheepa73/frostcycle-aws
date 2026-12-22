FrostCycle walk-in site (static). Must be served over http(s); opening index.html by double-click will not load the WebGL textures.

Laptop test:   cd frostcycle-site && python -m http.server 8080   -> http://localhost:8080

AWS Amplify Hosting (fastest for a competition): Amplify console > Deploy without Git > drag the frostcycle-site ZIP (index.html must be at the ZIP root) .
AWS S3 + CloudFront: aws s3 sync . s3://YOUR-BUCKET --delete   (bucket private, CloudFront Origin Access Control, default root object index.html).
Already using the frostcycle-aws CDK repo: copy assets/ and photos/ and index.html into site/ , or replace web/ files and run npm run build:site.
