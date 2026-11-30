"""Check OOXML parts after the core or browser test creates a DOCX."""
from pathlib import Path
import os
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
NS = {"w": W[1:-1]}


def paragraph_text(paragraph):
    return "".join(part.text or "" for part in paragraph.findall(".//w:t", NS))


def properties(paragraph):
    def normalized(child):
        return child.tag, child.attrib, [normalized(item) for item in sorted(child, key=lambda value: value.tag)]
    return [normalized(item) for item in (
        paragraph.find("w:pPr", NS), *paragraph.findall("w:r/w:rPr", NS)
    )]


reference = None
if os.getenv("MOOC_WORD_REFERENCE"):
    with ZipFile(os.environ["MOOC_WORD_REFERENCE"]) as source:
        reference = ET.fromstring(source.read("word/document.xml"))

for argument in sys.argv[1:]:
    path = Path(argument)
    with ZipFile(path) as word:
        assert word.testzip() is None, path
        names = word.namelist()
        for name in names:
            if name.endswith((".xml", ".rels")):
                ET.fromstring(word.read(name))
        document = word.read("word/document.xml").decode()
        styles = word.read("word/styles.xml").decode()
        for markup in ("keepNext", "keepLines", "numPr", "<w:br"):
            assert markup not in document and markup not in styles, (path, markup)
        assert not any(character in document for character in "\u200b\u200c\u200d\u200e\u200f\ufeff")
        values = [paragraph_text(p) for p in ET.fromstring(document).findall("./w:body/w:p", NS)]
        if path.stem == "brief":
            assert "简洁解析：按独立事件的定义。" in values
            assert "这一段只属于详细解析。" not in document
            assert values[1] == "一、单项选择题（本大题共1小题）"
            print(f"{path.name}: brief-only export verified")
            continue
        if "reference-style" in path.stem or path.stem == "reference-layout":
            root = ET.fromstring(document)
            paragraphs = root.findall("./w:body/w:p", NS)
            values = [paragraph_text(p) for p in paragraphs]
            assert values[1] == "一、单项选择题（本大题共1小题）" and "答案：B" in values
            assert values[2].startswith("1. 独立事件") and "（1分）" not in document
            assert not paragraphs[2].findall(".//w:br", NS)
            if reference is not None:
                original = reference.findall("./w:body/w:p", NS)
                answer_index = values.index("答案：B")
                explanation_index = next(i for i, text in enumerate(values) if text.startswith("解析："))
                for current, expected in [(0, 0), (1, 1), (2, 2), (3, 3), (answer_index, 7), (explanation_index, 8)]:
                    assert properties(paragraphs[current]) == properties(original[expected]), (path, current)
                for tag in ["pgSz", "pgMar"]:
                    generated = root.find(".//w:sectPr/w:" + tag, NS).attrib
                    expected = reference.find(".//w:sectPr/w:" + tag, NS).attrib
                    assert all(generated.get(k) == v for k, v in expected.items()), (path, tag)
            assert 'w:val="16A34A"' in document and 'w:val="2563EB"' in document
            assert "pageBreakBefore" not in document and "w:instrText" not in document
            assert "答案来源：" not in document and "待补充" not in document
            if path.stem == "reference-layout":
                assert "概率论分类题库" in document
                assert values.index("一、单项选择题（本大题共1小题）") < values.index("二、多项选择题（本大题共1小题）")
                assert "四、判断题（本大题共1小题）" in values and "答案：AC" in values and "答案：对" in values
            else:
                assert any(name.startswith("word/media/") and name.endswith(".png") for name in names)
            print(f"{path.name}: compact reference layout and OOXML verified")
            continue
        header = word.read("word/header1.xml").decode()
        footer = word.read("word/footer1.xml").decode()
        assert "独立事件" in document
        assert "互斥" in document and "w:tbl" in document
        assert "w:instrText" in document and "TOC" in document
        assert "w:eastAsia=\"宋体\"" in document
        assert "w:pageBreakBefore" in document
        assert "PAGE" in footer
        assert "待补充" not in document
        if path.stem == "core":
            assert "由独立性定义" in document and "概率论讲义" in header
        else:
            assert "联合概率等于概率乘积" in document and "复习讲义" in header
            assert "简洁解析：独立性的定义。" in values
            assert "图片未嵌入" not in document
            assert any(name.startswith("word/media/") and name.endswith(".png") for name in names)
        print(f"{path.name}: ZIP and OOXML structure verified")
