const natural = require("natural");
const TfIdf = natural.TfIdf;

module.exports.getRecommendations = (user, listings) => {
  if (!user || !user.wishlist || user.wishlist.length === 0) {
    return [];
  }

  const tfidf = new TfIdf();

  // 1️⃣ Build corpus from listings
  listings.forEach(listing => {
    tfidf.addDocument(
      `${listing.title} ${listing.description} ${listing.location} ${listing.country}`
    );
  });

  // 2️⃣ Build user preference document
  const userText = user.wishlist
    .map(
      l => `${l.title} ${l.description} ${l.location} ${l.country}`
    )
    .join(" ");

  tfidf.addDocument(userText);
  const userIndex = listings.length;

  // 3️⃣ Compute similarity scores
  const results = listings.map((listing, index) => {
    let score = 0;

    tfidf.tfidfs(userText, (i, measure) => {
      if (i === index) score = measure;
    });

    return { listing, score };
  });

  // 4️⃣ Sort & return top results
  return results
    .filter(r => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(r => r.listing);
};
