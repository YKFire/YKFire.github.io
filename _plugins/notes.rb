# frozen_string_literal: true

# Keep the original Markdown and permalinks intact. New posts can supply
# description and cover directly, or fall back to the first paragraph.
Jekyll::Hooks.register :site, :post_read do |site|
  notes = site.data.fetch("notes", {})
  site.posts.docs.each do |post|
    note = notes.fetch(File.basename(post.path), {})
    post.data["description"] ||= note["summary"]
    post.data["cover"] ||= note["cover"] || post.date.yday % 18 + 1
    post.data["tags"] = Array(note["topics"]) | Array(post.data["tags"])
    text = post.content.gsub(/```.*?```|!\[.*?\]\(.*?\)/m, "")
    words = text.scan(/\p{Han}|[[:alnum:]]+/).length
    post.data["minutes"] = [(words / 350.0).ceil, 1].max
  end
  site.data["topics"] = site.categories.sort_by { |name, posts| [-posts.length, name] }
  site.data["labels"] = site.tags.sort_by { |name, posts| [name == "学习" ? 1 : 0, -posts.size, name] }
end
